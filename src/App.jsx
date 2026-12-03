import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, dateForInput, prettyDate } from './api';

const NAV = [
  { id: 'announcements', label: 'Announcements', icon: '✳' },
  { id: 'events', label: 'Events', icon: '▦' },
  { id: 'reports', label: 'Problem reports', icon: '⌁', members: true },
  { id: 'volunteer', label: 'Volunteer', icon: '♡', members: true }
];

const emptyForms = {
  announcement: { title: '', category: 'General', message: '' },
  event: { title: '', details: '', date: '', place: '', maxPeople: 30 },
  activity: { title: '', details: '', date: '', slots: 15 },
  report: { title: '', details: '', category: 'Maintenance', place: '' }
};

function App() {
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [tab, setTab] = useState('announcements');
  const [notice, setNotice] = useState(null);
  const noticeSequence = useRef(0);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [announcements, setAnnouncements] = useState([]);
  const [events, setEvents] = useState([]);
  const [reports, setReports] = useState([]);
  const [activities, setActivities] = useState([]);
  const [rsvps, setRsvps] = useState([]);
  const [signups, setSignups] = useState([]);
  const [dashboard, setDashboard] = useState(null);
  const [users, setUsers] = useState([]);
  const [editor, setEditor] = useState(null);
  const [form, setForm] = useState({});
  const [authMode, setAuthMode] = useState('login');
  const [authForm, setAuthForm] = useState({ name: '', email: '', password: '' });
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileName, setProfileName] = useState('');

  const isAdmin = user?.role === 'admin';
  const isMember = Boolean(user);
  const announce = (kind, message) => setNotice({ id: ++noticeSequence.current, kind, message });
  const clearNotice = () => setNotice(null);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(null), 4500);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  const loadTab = useCallback(async (target = tab, query = search) => {
    setLoading(true);
    try {
      if (target === 'announcements') {
        const data = await api(`/announcements?q=${encodeURIComponent(query)}`);
        setAnnouncements(data.items || []);
      } else if (target === 'events') {
        const data = await api(`/events?q=${encodeURIComponent(query)}`);
        setEvents(data.items || []);
        if (user) {
          const joined = await api('/events/my-rsvps');
          setRsvps(joined.ids || []);
        } else setRsvps([]);
      } else if (target === 'reports' && user) {
        const data = await api(`/reports?q=${encodeURIComponent(query)}`);
        setReports(data.items || []);
      } else if (target === 'volunteer' && user) {
        const data = await api(`/activities?q=${encodeURIComponent(query)}`);
        setActivities(data.items || []);
        const joined = await api('/activities/my-signups');
        setSignups(joined.ids || []);
      } else if (target === 'admin' && isAdmin) {
        const [dashboardData, userData, reportData] = await Promise.all([
          api('/admin/dashboard'), api(`/admin/users?q=${encodeURIComponent(query)}`), api('/reports')
        ]);
        setDashboard(dashboardData.counts);
        setUsers(userData.items || []);
        setReports(reportData.items || []);
      }
    } catch (error) {
      if (error.status === 401) {
        localStorage.removeItem('communityhub_token');
        setUser(null);
        announce('error', 'Your session ended. Please log in again.');
      } else announce('error', error.message);
    } finally {
      setLoading(false);
    }
  }, [tab, search, user, isAdmin]);

  useEffect(() => {
    let active = true;
    const restoreSession = async () => {
      const token = localStorage.getItem('communityhub_token');
      if (token) {
        try {
          const data = await api('/auth/me');
          if (active) setUser(data.user);
        } catch (_error) {
          localStorage.removeItem('communityhub_token');
        }
      }
      if (active) setAuthReady(true);
    };
    restoreSession();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (authReady) loadTab(tab, search);
  }, [authReady, tab, user?.id, user?.role]);

  const refresh = () => loadTab(tab, search);
  const goTo = (next) => {
    setTab(next);
    setSearch('');
    setEditor(null);
    clearNotice();
  };

  const handleAuth = async (event) => {
    event.preventDefault();
    try {
      const path = authMode === 'signup' ? '/auth/signup' : '/auth/login';
      const payload = await api(path, { method: 'POST', body: JSON.stringify(authForm) });
      localStorage.setItem('communityhub_token', payload.token);
      setUser(payload.user);
      setAuthForm({ name: '', email: '', password: '' });
      announce('success', authMode === 'signup' ? 'Your member account has been created.' : 'Welcome back.');
      setTab('announcements');
    } catch (error) { announce('error', error.message); }
  };

  const logout = () => {
    localStorage.removeItem('communityhub_token');
    setUser(null);
    setTab('announcements');
    setProfileOpen(false);
    setEditor(null);
    announce('success', 'You have been logged out.');
  };

  const openEditor = (kind, item = null) => {
    setEditor({ kind, id: item?._id || null });
    const defaults = { ...emptyForms[kind] };
    if (item) {
      if (kind === 'announcement') setForm({ title: item.title, category: item.category, message: item.message });
      if (kind === 'event') setForm({ title: item.title, details: item.details, date: dateForInput(item.date), place: item.place, maxPeople: item.maxPeople });
      if (kind === 'activity') setForm({ title: item.title, details: item.details, date: dateForInput(item.date), slots: item.slots });
    } else setForm(defaults);
    clearNotice();
  };

  const saveEditor = async (event) => {
    event.preventDefault();
    if (!editor) return;
    const kind = editor.kind;
    const labels = { announcement: 'announcement', event: 'event', activity: 'volunteer activity' };
    const verb = editor.id ? 'update' : 'create';
    if (!window.confirm(`Are you sure you want to ${verb} this ${labels[kind]}?`)) return;
    const endpoint = kind === 'announcement' ? '/announcements' : kind === 'event' ? '/events' : '/activities';
    try {
      await api(editor.id ? `${endpoint}/${editor.id}` : endpoint, {
        method: editor.id ? 'PUT' : 'POST', body: JSON.stringify(form)
      });
      setEditor(null);
      announce('success', `The ${labels[kind]} was ${editor.id ? 'updated' : 'created'} successfully.`);
      refresh();
    } catch (error) { announce('error', error.message); }
  };

  const deleteItem = async (kind, item) => {
    const labels = { announcement: 'announcement', event: 'event', activity: 'volunteer activity' };
    if (!window.confirm(`Delete “${item.title}”? This cannot be undone.`)) return;
    const endpoint = kind === 'announcement' ? '/announcements' : kind === 'event' ? '/events' : '/activities';
    try {
      await api(`${endpoint}/${item._id}`, { method: 'DELETE' });
      announce('success', `The ${labels[kind]} was deleted.`);
      refresh();
    } catch (error) { announce('error', error.message); }
  };

  const toggleRsvp = async (eventItem) => {
    const joined = rsvps.includes(eventItem._id);
    const action = joined ? 'leave' : 'join';
    if (!window.confirm(`Are you sure you want to ${action} “${eventItem.title}”?`)) return;
    try {
      await api(`/events/${eventItem._id}/rsvp`, { method: joined ? 'DELETE' : 'POST' });
      announce('success', joined ? 'You left the event.' : 'You joined the event.');
      refresh();
    } catch (error) { announce('error', error.message); }
  };

  const toggleSignup = async (activity) => {
    const joined = signups.includes(activity._id);
    const action = joined ? 'cancel your signup for' : 'sign up for';
    if (!window.confirm(`Are you sure you want to ${action} “${activity.title}”?`)) return;
    try {
      await api(`/activities/${activity._id}/signup`, { method: joined ? 'DELETE' : 'POST' });
      announce('success', joined ? 'Your volunteer signup was cancelled.' : 'You are signed up. Thank you for volunteering!');
      refresh();
    } catch (error) { announce('error', error.message); }
  };

  const createReport = async (event) => {
    event.preventDefault();
    if (!window.confirm('Submit this problem report?')) return;
    try {
      await api('/reports', { method: 'POST', body: JSON.stringify(form) });
      setEditor(null);
      setForm({ ...emptyForms.report });
      announce('success', 'Your problem report has been submitted.');
      refresh();
    } catch (error) { announce('error', error.message); }
  };

  const changeReportStatus = async (item, status) => {
    if (!window.confirm(`Change this report’s status to “${status}”?`)) { refresh(); return; }
    try {
      await api(`/reports/${item._id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
      announce('success', 'The report status was updated.');
      refresh();
    } catch (error) { announce('error', error.message); }
  };

  const changeRole = async (person, role) => {
    if (person._id === user?.id || person._id === user?._id) {
      announce('error', 'You cannot change your own administrator role here.');
      refresh();
      return;
    }
    if (!window.confirm(`Make ${person.name} a${role === 'admin' ? 'n administrator' : ' member'}?`)) { refresh(); return; }
    try {
      await api(`/admin/users/${person._id}/role`, { method: 'PATCH', body: JSON.stringify({ role }) });
      announce('success', `${person.name} is now ${role === 'admin' ? 'an administrator' : 'a member'}.`);
      refresh();
    } catch (error) { announce('error', error.message); }
  };

  const saveProfile = async (event) => {
    event.preventDefault();
    if (!window.confirm('Save your profile name?')) return;
    try {
      const data = await api('/profile', { method: 'PATCH', body: JSON.stringify({ name: profileName }) });
      setUser(data.user);
      setProfileOpen(false);
      announce('success', 'Your profile was updated.');
    } catch (error) { announce('error', error.message); }
  };

  const formField = (name, label, options = {}) => (
    <label className={`field ${options.wide ? 'field-wide' : ''}`} key={name}>
      <span>{label}{options.required === false ? ' (optional)' : ''}</span>
      {options.multiline ? (
        <textarea required={options.required !== false} rows={options.rows || 4} value={form[name] ?? ''}
          onChange={(e) => setForm({ ...form, [name]: e.target.value })} placeholder={options.placeholder || ''} />
      ) : options.select ? (
        <select required={options.required !== false} value={form[name] ?? ''}
          onChange={(e) => setForm({ ...form, [name]: e.target.value })}>
          {options.select.map((choice) => <option key={choice} value={choice}>{choice}</option>)}
        </select>
      ) : (
        <input required={options.required !== false} type={options.type || 'text'} min={options.min} max={options.max}
          value={form[name] ?? ''} onChange={(e) => setForm({ ...form, [name]: e.target.value })}
          placeholder={options.placeholder || ''} />
      )}
    </label>
  );

  const editorPanel = () => {
    if (!editor) return null;
    if (editor.kind === 'report') return (
      <form className="editor-panel" onSubmit={createReport}>
        <div className="editor-heading"><div><span className="eyebrow">COMMUNITY FEEDBACK</span><h3>Report a problem</h3></div><button type="button" className="icon-button" onClick={() => setEditor(null)} aria-label="Close">×</button></div>
        <div className="form-grid">
          {formField('title', 'Problem title')}
          {formField('category', 'Category', { select: ['Maintenance', 'Safety', 'Cleanliness', 'Roads and traffic', 'Public spaces', 'Other'] })}
          {formField('place', 'Location (describe in words)', { wide: true, placeholder: 'Example: Near the community hall' })}
          {formField('details', 'What happened?', { multiline: true, wide: true })}
        </div>
        <div className="form-actions"><button type="button" className="button button-quiet" onClick={() => setEditor(null)}>Cancel</button><button className="button button-primary">Submit report</button></div>
      </form>
    );
    const isAnnouncement = editor.kind === 'announcement';
    const isEvent = editor.kind === 'event';
    const heading = isAnnouncement ? 'announcement' : isEvent ? 'event' : 'volunteer activity';
    return (
      <form className="editor-panel" onSubmit={saveEditor}>
        <div className="editor-heading"><div><span className="eyebrow">ADMINISTRATION</span><h3>{editor.id ? 'Edit' : 'Create'} {heading}</h3></div><button type="button" className="icon-button" onClick={() => setEditor(null)} aria-label="Close">×</button></div>
        <div className="form-grid">
          {formField('title', 'Title', { wide: true })}
          {isAnnouncement ? <>{formField('category', 'Category')}{formField('message', 'Message', { multiline: true, wide: true })}</> : <>
            {formField('date', 'Date and time', { type: 'datetime-local' })}
            {isEvent ? <>{formField('place', 'Place')}{formField('maxPeople', 'Maximum people', { type: 'number', min: 1 })}</> : formField('slots', 'Volunteer slots', { type: 'number', min: 1 })}
            {formField('details', 'Details', { multiline: true, wide: true })}
          </>}
        </div>
        <div className="form-actions"><button type="button" className="button button-quiet" onClick={() => setEditor(null)}>Cancel</button><button className="button button-primary">{editor.id ? 'Save changes' : 'Create'}</button></div>
      </form>
    );
  };

  const searchBox = (placeholder = 'Search this list') => (
    <form className="search-form" onSubmit={(e) => { e.preventDefault(); loadTab(tab, search); }}>
      <span className="search-icon">⌕</span>
      <input aria-label="Search" placeholder={placeholder} value={search} onChange={(e) => setSearch(e.target.value)} />
      {search && <button type="button" className="clear-search" onClick={() => { setSearch(''); loadTab(tab, ''); }}>Clear</button>}
      <button type="submit" className="search-submit">Search</button>
    </form>
  );

  const pageHeader = (eyebrow, title, description, action = null) => (
    <div className="page-heading"><div><span className="eyebrow">{eyebrow}</span><h1>{title}</h1><p>{description}</p></div>{action}</div>
  );

  const content = () => {
    if (tab === 'announcements') return <>
      {pageHeader('THE COMMUNITY BOARD', 'Announcements', 'The latest updates and notices from your community.', isAdmin && <button className="button button-primary" onClick={() => openEditor('announcement')}>＋ New announcement</button>)}
      {searchBox('Search announcements')}
      {editor?.kind === 'announcement' && editorPanel()}
      <div className="announcement-list">
        {announcements.map((item) => <article className="announcement-card" key={item._id}>
          <div className="announcement-mark">✳</div><div className="announcement-body"><div className="card-meta"><span className="tag">{item.category}</span><span>{prettyDate(item.createdAt)}</span></div><h3>{item.title}</h3><p>{item.message}</p><span className="posted-by">Posted by {item.postedBy?.name || 'Community staff'}</span></div>
          {isAdmin && <div className="card-controls"><button className="text-button" onClick={() => openEditor('announcement', item)}>Edit</button><button className="text-button danger-text" onClick={() => deleteItem('announcement', item)}>Delete</button></div>}
        </article>)}
      </div>
      {!announcements.length && <EmptyState loading={loading} title="No announcements found" detail={search ? 'Try a different search term.' : 'Community updates will appear here when they are posted.'} />}
    </>;

    if (tab === 'events') return <>
      {pageHeader('WHAT’S HAPPENING', 'Community events', 'Discover what is coming up and reserve your place.', isAdmin && <button className="button button-primary" onClick={() => openEditor('event')}>＋ New event</button>)}
      {searchBox('Search events by name or place')}
      {editor?.kind === 'event' && editorPanel()}
      <div className="card-grid">
        {events.map((item) => {
          const joined = rsvps.includes(item._id);
          const full = item.rsvpCount >= item.maxPeople;
          return <article className="event-card" key={item._id}>
            <div className="event-date"><span>{new Date(item.date).toLocaleDateString([], { month: 'short' }).toUpperCase()}</span><strong>{new Date(item.date).getDate()}</strong></div>
            <div className="event-content"><div className="card-meta"><span>COMMUNITY EVENT</span><span>{item.rsvpCount}/{item.maxPeople} joined</span></div><h3>{item.title}</h3><p>{item.details}</p><div className="event-facts"><span>◷ {prettyDate(item.date)}</span><span>⌖ {item.place}</span></div>
              <div className="capacity"><span style={{ width: `${Math.min(100, (item.rsvpCount / item.maxPeople) * 100)}%` }} /></div>
              <div className="event-actions">{isMember ? <button className={`button ${joined ? 'button-outline' : 'button-primary'}`} disabled={full && !joined} onClick={() => toggleRsvp(item)}>{joined ? 'Leave event' : full ? 'Event full' : 'Join event'}</button> : <button className="button button-outline" onClick={() => { setAuthMode('login'); document.getElementById('auth-card')?.scrollIntoView({ behavior: 'smooth' }); }}>Log in to join</button>}
                {isAdmin && <div className="inline-controls"><button className="text-button" onClick={() => openEditor('event', item)}>Edit</button><button className="text-button danger-text" onClick={() => deleteItem('event', item)}>Delete</button></div>}</div>
            </div>
          </article>;
        })}
      </div>
      {!events.length && <EmptyState loading={loading} title="No events found" detail="Check back for upcoming community events." />}
    </>;

    if (tab === 'reports') return <>
      {pageHeader('COMMUNITY CARE', isAdmin ? 'Problem reports' : 'Report a problem', isAdmin ? 'Review reports submitted by members and keep their status up to date.' : 'Let community staff know when something needs attention.', !isAdmin && <button className="button button-primary" onClick={() => { setForm({ ...emptyForms.report }); setEditor({ kind: 'report', id: null }); }}>＋ New report</button>)}
      {searchBox('Search problem reports')}
      {editor?.kind === 'report' && editorPanel()}
      <div className="report-list">
        {reports.map((item) => <article className="report-card" key={item._id}>
          <div className="report-indicator"><span className={`status-dot ${item.status.toLowerCase().replace(' ', '-')}`} /></div>
          <div className="report-main"><div className="card-meta"><span className="tag">{item.category}</span><span>{prettyDate(item.createdAt)}</span></div><h3>{item.title}</h3><p>{item.details}</p><div className="report-location">⌖ {item.place} {isAdmin && <span>· Reported by {item.reportedBy?.name || 'Member'}</span>}</div></div>
          <div className="report-status"><span className={`status-pill ${item.status.toLowerCase().replace(' ', '-')}`}>{item.status}</span>{isAdmin && <select aria-label={`Update status for ${item.title}`} value={item.status} onChange={(e) => changeReportStatus(item, e.target.value)}><option>New</option><option>In progress</option><option>Resolved</option></select>}</div>
        </article>)}
      </div>
      {!reports.length && <EmptyState loading={loading} title="No problem reports yet" detail={isAdmin ? 'Reports submitted by members will appear here.' : 'Reports you submit will appear here so you can follow their progress.'} />}
    </>;

    if (tab === 'volunteer') return <>
      {pageHeader('LEND A HAND', 'Volunteer activities', 'Give a little time and help make your community stronger.', isAdmin && <button className="button button-primary" onClick={() => openEditor('activity')}>＋ New activity</button>)}
      {searchBox('Search volunteer activities')}
      {editor?.kind === 'activity' && editorPanel()}
      <div className="card-grid">
        {activities.map((item) => {
          const joined = signups.includes(item._id);
          const full = item.signupCount >= item.slots;
          return <article className="volunteer-card" key={item._id}><div className="volunteer-icon">♡</div><div className="card-meta"><span>VOLUNTEER OPPORTUNITY</span><span>{item.signupCount}/{item.slots} spots</span></div><h3>{item.title}</h3><p>{item.details}</p><div className="event-facts"><span>◷ {prettyDate(item.date)}</span></div><div className="capacity"><span style={{ width: `${Math.min(100, (item.signupCount / item.slots) * 100)}%` }} /></div><div className="event-actions">{isMember ? <button className={`button ${joined ? 'button-outline' : 'button-primary'}`} disabled={full && !joined} onClick={() => toggleSignup(item)}>{joined ? 'Cancel signup' : full ? 'All spots filled' : 'Sign me up'}</button> : <span className="muted-small">Log in to volunteer</span>}{isAdmin && <div className="inline-controls"><button className="text-button" onClick={() => openEditor('activity', item)}>Edit</button><button className="text-button danger-text" onClick={() => deleteItem('activity', item)}>Delete</button></div>}</div></article>;
        })}
      </div>
      {!activities.length && <EmptyState loading={loading} title="No volunteer activities found" detail="New opportunities will be listed here." />}
    </>;

    if (tab === 'admin' && isAdmin) return <>
      {pageHeader('SITE MANAGEMENT', 'Admin dashboard', 'A quick view of CommunityHub activity and account access.')}
      <div className="stats-grid">
        {[
          ['Total users', dashboard?.users, 'People registered'], ['Announcements', dashboard?.announcements, 'Community notices'], ['Events', dashboard?.events, `${dashboard?.rsvps ?? 0} event RSVPs`], ['Problem reports', dashboard?.reports, `${dashboard?.newReports ?? 0} new reports`], ['Volunteer activities', dashboard?.activities, `${dashboard?.signups ?? 0} signups`]
        ].map(([label, value, detail]) => <div className="stat-card" key={label}><span>{label}</span><strong>{value ?? '—'}</strong><small>{detail}</small></div>)}
      </div>
      <div className="admin-users-section"><div className="section-heading"><div><span className="eyebrow">ACCESS CONTROL</span><h2>Manage members</h2><p>Promote a trusted member to administrator when needed.</p></div></div>
        {searchBox('Search users by name, email or role')}
        <div className="user-list">{users.map((person) => <div className="user-row" key={person._id}><div className="avatar">{person.name?.slice(0, 1).toUpperCase()}</div><div className="user-identity"><strong>{person.name}</strong><span>{person.email}</span></div><span className={`role-pill ${person.role}`}>{person.role}</span>{person._id !== (user?.id || user?._id) && <button className="button button-small button-outline" onClick={() => changeRole(person, person.role === 'admin' ? 'member' : 'admin')}>{person.role === 'admin' ? 'Make member' : 'Make admin'}</button>}</div>)}</div>
      </div>
      <div className="admin-note"><strong>Admin reminder</strong><span>Administrator-only actions are also protected by the server, not just hidden from the page.</span></div>
    </>;

    return <EmptyState title="Page unavailable" detail="Choose another section from the navigation." />;
  };

  if (!authReady) return <div className="loading-screen"><div className="brand-symbol">C</div><span>Opening your community space…</span></div>;

  return <div className="app-shell">
    <header className="topbar"><button className="brand" onClick={() => goTo('announcements')}><span className="brand-symbol">C</span><span>Community<span>Hub</span></span></button>
      <nav className="desktop-nav" aria-label="Main navigation">{NAV.filter((item) => !item.members || isMember).map((item) => <button key={item.id} className={tab === item.id ? 'nav-link active' : 'nav-link'} onClick={() => goTo(item.id)}><span>{item.icon}</span>{item.label}</button>)}{isAdmin && <button className={tab === 'admin' ? 'nav-link active' : 'nav-link'} onClick={() => goTo('admin')}><span>▤</span>Admin</button>}</nav>
      <div className="account-area">{user ? <><button className="account-button" onClick={() => { setProfileName(user.name); setProfileOpen(!profileOpen); }}><span className="avatar avatar-small">{user.name?.slice(0, 1).toUpperCase()}</span><span className="account-name">{user.name.split(' ')[0]}</span><span className="chevron">⌄</span></button><button className="logout-button" onClick={logout}>Log out</button></> : <button className="button button-primary button-login" onClick={() => { setAuthMode('login'); document.getElementById('auth-card')?.scrollIntoView({ behavior: 'smooth' }); }}>Log in</button>}</div>
      {profileOpen && <form className="profile-popover" onSubmit={saveProfile}><strong>Your profile</strong><label className="field"><span>Name</span><input value={profileName} onChange={(e) => setProfileName(e.target.value)} required minLength={2} /></label><div className="profile-actions"><button className="button button-quiet button-small" type="button" onClick={() => setProfileOpen(false)}>Cancel</button><button className="button button-primary button-small">Save</button></div><span className="profile-email">{user.email} · {user.role}</span></form>}
    </header>

    <main className="main-layout"><aside className="sidebar"><div className="sidebar-intro"><span className="eyebrow">YOUR NEIGHBOURHOOD</span><h2>A better community starts together.</h2><p>Stay informed, take part, and help make things better.</p></div><div className="sidebar-menu"><span className="menu-label">EXPLORE</span>{NAV.filter((item) => !item.members || isMember).map((item) => <button key={item.id} className={tab === item.id ? 'side-link active' : 'side-link'} onClick={() => goTo(item.id)}><span>{item.icon}</span>{item.label}<b>›</b></button>)}{isAdmin && <button className={tab === 'admin' ? 'side-link active' : 'side-link'} onClick={() => goTo('admin')}><span>▤</span>Admin dashboard<b>›</b></button>}</div><div className="sidebar-bottom"><span className="online-dot" /> A shared space for everyone <small>CommunityHub · CS221 Project</small></div></aside>
      <section className="content-area">
        {notice && <div key={notice.id} className={`notice ${notice.kind}`} role="status"><span>{notice.kind === 'success' ? '✓' : '!'}</span>{notice.message}<button onClick={clearNotice} aria-label="Dismiss">×</button></div>}
        {content()}
        <footer className="page-footer"><span>CommunityHub</span><span>Built for a more connected community.</span></footer>
      </section>
    </main>

    {!isMember && <section className="auth-section" id="auth-card"><div className="auth-copy"><span className="eyebrow">BE PART OF IT</span><h2>Your community is better with you in it.</h2><p>Create an account to join events, report local problems, and volunteer for activities.</p><div className="auth-perks"><span>✓ Follow your reports</span><span>✓ Save your event spot</span><span>✓ Join local initiatives</span></div></div><div className="auth-card"><div className="auth-tabs"><button className={authMode === 'login' ? 'active' : ''} onClick={() => { setAuthMode('login'); clearNotice(); }}>Log in</button><button className={authMode === 'signup' ? 'active' : ''} onClick={() => { setAuthMode('signup'); clearNotice(); }}>Create account</button></div><form onSubmit={handleAuth}>{authMode === 'signup' && <label className="field"><span>Full name</span><input autoComplete="name" value={authForm.name} onChange={(e) => setAuthForm({ ...authForm, name: e.target.value })} required minLength={2} placeholder="Your name" /></label>}<label className="field"><span>Email address</span><input type="email" autoComplete="email" value={authForm.email} onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })} required placeholder="you@example.com" /></label><label className="field"><span>Password</span><input type="password" autoComplete={authMode === 'login' ? 'current-password' : 'new-password'} value={authForm.password} onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })} required minLength={8} placeholder="At least 8 characters" /></label><button className="button button-primary auth-submit">{authMode === 'signup' ? 'Create my account' : 'Log in to CommunityHub'}</button><p className="auth-footnote">Use made-up sample information for this class project.</p></form></div></section>}
    <div className="mobile-bottom-nav">{NAV.filter((item) => !item.members || isMember).map((item) => <button key={item.id} className={tab === item.id ? 'active' : ''} onClick={() => goTo(item.id)}><span>{item.icon}</span><small>{item.id === 'reports' ? 'Reports' : item.label}</small></button>)}{isAdmin && <button className={tab === 'admin' ? 'active' : ''} onClick={() => goTo('admin')}><span>▤</span><small>Admin</small></button>}</div>
  </div>;
}

function EmptyState({ loading, title, detail }) {
  return <div className="empty-state"><div className="empty-icon">{loading ? '…' : '◌'}</div><h3>{loading ? 'Loading…' : title}</h3><p>{loading ? 'Getting the latest community information.' : detail}</p></div>;
}

export default App;
