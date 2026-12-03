const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const connectDB = require('./db');
const { User, Announcement, Event, RSVP, Report, Activity, Signup } = require('./models');
const { makeToken, requireAuth, requireAdmin } = require('./auth');

const app = express();
app.set('trust proxy', 1);
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(express.json({ limit: '100kb' }));
// Normalize API paths for Vercel deployment
app.use((req, res, next) => {
  const pathOnly = req.url.split('?')[0];

  // Keep existing /api paths unchanged
  if (pathOnly === '/api' || pathOnly.startsWith('/api/')) {
    return next();
  }

  // Add /api when Vercel strips the prefix
  req.url = `/api${req.url.startsWith('/') ? '' : '/'}${req.url}`;

  next();
});
app.use(async (_req, _res, next) => {
  try { await connectDB(); next(); }
  catch (error) { next(error); }
});

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false, message: { message: 'Too many attempts. Please wait a little and try again.' } });
const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
const isId = (id) => mongoose.isValidObjectId(id);
const clean = (value, max = 5000) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const searchRegex = (q) => new RegExp(clean(q, 80).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
const publicUser = (user) => ({ id: user._id, name: user.name, email: user.email, role: user.role });

app.get('/api/health', (_req, res) => res.json({ status: 'ok', service: 'CommunityHub API' }));

// Authentication and profile
app.post('/api/auth/signup', authLimiter, asyncRoute(async (req, res) => {
  const name = clean(req.body.name, 80);
  const email = clean(req.body.email, 160).toLowerCase();
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  if (name.length < 2 || !/^\S+@\S+\.\S+$/.test(email) || password.length < 8) {
    return res.status(400).json({ message: 'Enter a name, a valid email address, and a password with at least 8 characters.' });
  }
  const existing = await User.findOne({ email });
  if (existing) return res.status(409).json({ message: 'That email address is already registered.' });
  const passwordHash = await bcrypt.hash(password, 12);
  const user = await User.create({ name, email, passwordHash, role: 'member' });
  res.status(201).json({ token: makeToken(user), user: publicUser(user) });
}));

app.post('/api/auth/login', authLimiter, asyncRoute(async (req, res) => {
  const email = clean(req.body.email, 160).toLowerCase();
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const user = await User.findOne({ email }).select('+passwordHash');
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    return res.status(401).json({ message: 'The email address or password is incorrect.' });
  }
  res.json({ token: makeToken(user), user: publicUser(user) });
}));

app.get('/api/auth/me', requireAuth, (req, res) => res.json({ user: publicUser(req.user) }));
app.patch('/api/profile', requireAuth, asyncRoute(async (req, res) => {
  const name = clean(req.body.name, 80);
  if (name.length < 2) return res.status(400).json({ message: 'Name must contain at least 2 characters.' });
  req.user.name = name;
  await req.user.save();
  res.json({ user: publicUser(req.user) });
}));

// Announcements
app.get('/api/announcements', asyncRoute(async (req, res) => {
  const q = clean(req.query.q, 80);
  const filter = q ? { $or: [{ title: searchRegex(q) }, { message: searchRegex(q) }, { category: searchRegex(q) }] } : {};
  const items = await Announcement.find(filter).populate('postedBy', 'name').sort({ createdAt: -1 }).limit(100);
  res.json({ items });
}));
app.post('/api/announcements', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const item = await Announcement.create({
    title: clean(req.body.title, 120), message: clean(req.body.message, 5000),
    category: clean(req.body.category, 40) || 'General', postedBy: req.user._id
  });
  res.status(201).json({ item });
}));
app.put('/api/announcements/:id', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ message: 'Invalid announcement.' });
  const item = await Announcement.findByIdAndUpdate(req.params.id, {
    title: clean(req.body.title, 120), message: clean(req.body.message, 5000), category: clean(req.body.category, 40) || 'General'
  }, { new: true, runValidators: true });
  if (!item) return res.status(404).json({ message: 'Announcement not found.' });
  res.json({ item });
}));
app.delete('/api/announcements/:id', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ message: 'Invalid announcement.' });
  const item = await Announcement.findByIdAndDelete(req.params.id);
  if (!item) return res.status(404).json({ message: 'Announcement not found.' });
  res.json({ message: 'Announcement deleted.' });
}));

// Events and RSVPs
app.get('/api/events', asyncRoute(async (req, res) => {
  const q = clean(req.query.q, 80);
  const filter = q ? { $or: [{ title: searchRegex(q) }, { details: searchRegex(q) }, { place: searchRegex(q) }] } : {};
  const events = await Event.find(filter).sort({ date: 1 }).limit(100);
  const items = await Promise.all(events.map(async (event) => ({
    ...event.toObject(), rsvpCount: await RSVP.countDocuments({ event: event._id })
  })));
  res.json({ items });
}));
app.post('/api/events', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const item = await Event.create({
    title: clean(req.body.title, 120), details: clean(req.body.details, 5000), date: req.body.date,
    place: clean(req.body.place, 160), maxPeople: Number(req.body.maxPeople), createdBy: req.user._id
  });
  res.status(201).json({ item: { ...item.toObject(), rsvpCount: 0 } });
}));
app.put('/api/events/:id', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ message: 'Invalid event.' });
  const item = await Event.findByIdAndUpdate(req.params.id, {
    title: clean(req.body.title, 120), details: clean(req.body.details, 5000), date: req.body.date,
    place: clean(req.body.place, 160), maxPeople: Number(req.body.maxPeople)
  }, { new: true, runValidators: true });
  if (!item) return res.status(404).json({ message: 'Event not found.' });
  res.json({ item: { ...item.toObject(), rsvpCount: await RSVP.countDocuments({ event: item._id }) } });
}));
app.delete('/api/events/:id', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ message: 'Invalid event.' });
  const item = await Event.findByIdAndDelete(req.params.id);
  if (!item) return res.status(404).json({ message: 'Event not found.' });
  await RSVP.deleteMany({ event: item._id });
  res.json({ message: 'Event deleted.' });
}));
app.post('/api/events/:id/rsvp', requireAuth, asyncRoute(async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ message: 'Invalid event.' });
  const event = await Event.findById(req.params.id);
  if (!event) return res.status(404).json({ message: 'Event not found.' });
  const existing = await RSVP.findOne({ event: event._id, user: req.user._id });
  if (existing) return res.status(409).json({ message: 'You have already joined this event.' });
  const count = await RSVP.countDocuments({ event: event._id });
  if (count >= event.maxPeople) return res.status(409).json({ message: 'This event has reached its maximum number of people.' });
  try { await RSVP.create({ event: event._id, user: req.user._id }); }
  catch (error) { if (error.code === 11000) return res.status(409).json({ message: 'You have already joined this event.' }); throw error; }
  res.status(201).json({ message: 'You have joined the event.' });
}));
app.delete('/api/events/:id/rsvp', requireAuth, asyncRoute(async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ message: 'Invalid event.' });
  await RSVP.findOneAndDelete({ event: req.params.id, user: req.user._id });
  res.json({ message: 'You have left the event.' });
}));
app.get('/api/events/my-rsvps', requireAuth, asyncRoute(async (req, res) => {
  const rows = await RSVP.find({ user: req.user._id }).select('event');
  res.json({ ids: rows.map((row) => row.event.toString()) });
}));

// Problem reports
app.get('/api/reports', requireAuth, asyncRoute(async (req, res) => {
  const q = clean(req.query.q, 80);
  const filter = req.user.role === 'admin' ? {} : { reportedBy: req.user._id };
  if (q) filter.$or = [{ title: searchRegex(q) }, { details: searchRegex(q) }, { category: searchRegex(q) }, { place: searchRegex(q) }, { status: searchRegex(q) }];
  const items = await Report.find(filter).populate('reportedBy', 'name').sort({ createdAt: -1 }).limit(150);
  res.json({ items });
}));
app.post('/api/reports', requireAuth, asyncRoute(async (req, res) => {
  const item = await Report.create({
    title: clean(req.body.title, 120), details: clean(req.body.details, 5000),
    category: clean(req.body.category, 60), place: clean(req.body.place, 160), reportedBy: req.user._id
  });
  res.status(201).json({ item });
}));
app.patch('/api/reports/:id/status', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ message: 'Invalid report.' });
  const status = req.body.status;
  if (!['New', 'In progress', 'Resolved'].includes(status)) return res.status(400).json({ message: 'Choose New, In progress, or Resolved.' });
  const item = await Report.findByIdAndUpdate(req.params.id, { status }, { new: true, runValidators: true });
  if (!item) return res.status(404).json({ message: 'Report not found.' });
  res.json({ item });
}));

// Volunteer activities and signups
app.get('/api/activities', asyncRoute(async (req, res) => {
  const q = clean(req.query.q, 80);
  const filter = q ? { $or: [{ title: searchRegex(q) }, { details: searchRegex(q) }] } : {};
  const activities = await Activity.find(filter).sort({ date: 1 }).limit(100);
  const items = await Promise.all(activities.map(async (activity) => ({
    ...activity.toObject(), signupCount: await Signup.countDocuments({ activity: activity._id })
  })));
  res.json({ items });
}));
app.post('/api/activities', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const item = await Activity.create({ title: clean(req.body.title, 120), details: clean(req.body.details, 5000), date: req.body.date, slots: Number(req.body.slots), createdBy: req.user._id });
  res.status(201).json({ item: { ...item.toObject(), signupCount: 0 } });
}));
app.put('/api/activities/:id', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ message: 'Invalid activity.' });
  const item = await Activity.findByIdAndUpdate(req.params.id, { title: clean(req.body.title, 120), details: clean(req.body.details, 5000), date: req.body.date, slots: Number(req.body.slots) }, { new: true, runValidators: true });
  if (!item) return res.status(404).json({ message: 'Activity not found.' });
  res.json({ item: { ...item.toObject(), signupCount: await Signup.countDocuments({ activity: item._id }) } });
}));
app.delete('/api/activities/:id', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ message: 'Invalid activity.' });
  const item = await Activity.findByIdAndDelete(req.params.id);
  if (!item) return res.status(404).json({ message: 'Activity not found.' });
  await Signup.deleteMany({ activity: item._id });
  res.json({ message: 'Activity deleted.' });
}));
app.post('/api/activities/:id/signup', requireAuth, asyncRoute(async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ message: 'Invalid activity.' });
  const activity = await Activity.findById(req.params.id);
  if (!activity) return res.status(404).json({ message: 'Activity not found.' });
  const existing = await Signup.findOne({ activity: activity._id, user: req.user._id });
  if (existing) return res.status(409).json({ message: 'You are already signed up for this activity.' });
  const count = await Signup.countDocuments({ activity: activity._id });
  if (count >= activity.slots) return res.status(409).json({ message: 'All volunteer slots have been filled.' });
  try { await Signup.create({ activity: activity._id, user: req.user._id }); }
  catch (error) { if (error.code === 11000) return res.status(409).json({ message: 'You are already signed up for this activity.' }); throw error; }
  res.status(201).json({ message: 'You are signed up for this activity.' });
}));
app.delete('/api/activities/:id/signup', requireAuth, asyncRoute(async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ message: 'Invalid activity.' });
  await Signup.findOneAndDelete({ activity: req.params.id, user: req.user._id });
  res.json({ message: 'Your volunteer signup was cancelled.' });
}));
app.get('/api/activities/my-signups', requireAuth, asyncRoute(async (req, res) => {
  const rows = await Signup.find({ user: req.user._id }).select('activity');
  res.json({ ids: rows.map((row) => row.activity.toString()) });
}));

// Admin dashboard and user roles
app.get('/api/admin/dashboard', requireAuth, requireAdmin, asyncRoute(async (_req, res) => {
  const [users, members, admins, announcements, events, reports, newReports, activities, rsvps, signups] = await Promise.all([
    User.countDocuments(), User.countDocuments({ role: 'member' }), User.countDocuments({ role: 'admin' }),
    Announcement.countDocuments(), Event.countDocuments(), Report.countDocuments(), Report.countDocuments({ status: 'New' }),
    Activity.countDocuments(), RSVP.countDocuments(), Signup.countDocuments()
  ]);
  res.json({ counts: { users, members, admins, announcements, events, reports, newReports, activities, rsvps, signups } });
}));
app.get('/api/admin/users', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  const q = clean(req.query.q, 80);
  const filter = q ? { $or: [{ name: searchRegex(q) }, { email: searchRegex(q) }, { role: searchRegex(q) }] } : {};
  const items = await User.find(filter).select('_id name email role createdAt').sort({ createdAt: -1 }).limit(150);
  res.json({ items });
}));
app.patch('/api/admin/users/:id/role', requireAuth, requireAdmin, asyncRoute(async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ message: 'Invalid user.' });
  if (!['member', 'admin'].includes(req.body.role)) return res.status(400).json({ message: 'Role must be member or admin.' });
  if (req.params.id === req.user._id.toString() && req.body.role !== 'admin') return res.status(400).json({ message: 'You cannot remove your own administrator access.' });
  const user = await User.findByIdAndUpdate(req.params.id, { role: req.body.role }, { new: true, runValidators: true }).select('_id name email role');
  if (!user) return res.status(404).json({ message: 'User not found.' });
  res.json({ user: publicUser(user) });
}));

app.use((_req, res) => res.status(404).json({ message: 'The requested API route was not found.' }));
app.use((error, _req, res, _next) => {
  if (error?.code === 11000) return res.status(409).json({ message: 'That record already exists.' });
  if (error?.name === 'ValidationError' || error?.name === 'CastError') return res.status(400).json({ message: error.message });
  console.error('CommunityHub API error:', error);
  const message = process.env.NODE_ENV === 'production' ? 'Something went wrong. Please try again.' : (error.message || 'Server error.');
  res.status(500).json({ message });
});

module.exports = app;
