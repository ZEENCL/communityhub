const mongoose = require('mongoose');
const { Schema } = mongoose;

const userSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ['member', 'admin'], default: 'member' }
}, { timestamps: true });

const announcementSchema = new Schema({
  title: { type: String, required: true, trim: true, maxlength: 120 },
  message: { type: String, required: true, trim: true, maxlength: 5000 },
  category: { type: String, required: true, trim: true, maxlength: 40 },
  postedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true }
}, { timestamps: true });

const eventSchema = new Schema({
  title: { type: String, required: true, trim: true, maxlength: 120 },
  details: { type: String, required: true, trim: true, maxlength: 5000 },
  date: { type: Date, required: true },
  place: { type: String, required: true, trim: true, maxlength: 160 },
  maxPeople: { type: Number, required: true, min: 1, max: 10000 },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true }
}, { timestamps: true });

const rsvpSchema = new Schema({
  event: { type: Schema.Types.ObjectId, ref: 'Event', required: true },
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true }
}, { timestamps: true });
rsvpSchema.index({ event: 1, user: 1 }, { unique: true });

const reportSchema = new Schema({
  title: { type: String, required: true, trim: true, maxlength: 120 },
  details: { type: String, required: true, trim: true, maxlength: 5000 },
  category: { type: String, required: true, trim: true, maxlength: 60 },
  place: { type: String, required: true, trim: true, maxlength: 160 },
  status: { type: String, enum: ['New', 'In progress', 'Resolved'], default: 'New' },
  reportedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true }
}, { timestamps: true });

const activitySchema = new Schema({
  title: { type: String, required: true, trim: true, maxlength: 120 },
  details: { type: String, required: true, trim: true, maxlength: 5000 },
  date: { type: Date, required: true },
  slots: { type: Number, required: true, min: 1, max: 10000 },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true }
}, { timestamps: true });

const signupSchema = new Schema({
  activity: { type: Schema.Types.ObjectId, ref: 'Activity', required: true },
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true }
}, { timestamps: true });
signupSchema.index({ activity: 1, user: 1 }, { unique: true });

const model = (name, schema) => mongoose.models[name] || mongoose.model(name, schema);
module.exports = {
  User: model('User', userSchema),
  Announcement: model('Announcement', announcementSchema),
  Event: model('Event', eventSchema),
  RSVP: model('RSVP', rsvpSchema),
  Report: model('Report', reportSchema),
  Activity: model('Activity', activitySchema),
  Signup: model('Signup', signupSchema)
};
