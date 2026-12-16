import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Activity, ArrowRight, Bell, BriefcaseBusiness,
  Building2, Check, ChevronDown, ChevronRight, CircleHelp,
  Clock3, Command, Ellipsis, Eye, EyeOff, FileText, GitBranch, GripVertical, Layers3,
  LayoutDashboard, Lock, Mail, Move, Plus, Search, Settings2, ShieldCheck, SlidersHorizontal,
  Sparkles, Users, X,
} from 'lucide-react'
import Tour from './Tour.jsx'
import { getTourSteps } from './tourSteps.js'

async function requestApi(path, { csrfToken, ...options } = {}) {
  const headers = new Headers(options.headers || {})
  if (options.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  if (csrfToken) headers.set('X-CSRF-Token', csrfToken)
  const response = await fetch(path, { ...options, headers, credentials: 'include' })
  const contentType = response.headers.get('content-type') || ''
  const result = contentType.includes('application/json') ? await response.json() : null
  if (!response.ok) {
    const error = new Error(result?.error || `Request failed (${response.status})`)
    error.status = response.status
    throw error
  }
  return result
}

function Avatar({ initials, color = 'violet', small = false }) {
  return <span className={`avatar avatar-${color}${small ? ' avatar-small' : ''}`}>{initials}</span>
}

const tourKey = (user) => `organize:tour-seen:${user.id}`

function hasSeenTour(user) {
  try {
    return localStorage.getItem(tourKey(user)) === '1'
  } catch {
    return false
  }
}

function rememberTour(user) {
  try {
    localStorage.setItem(tourKey(user), '1')
  } catch {
    // Storage can be blocked; the tour will simply be offered again next time.
  }
}

// A branch stays visible when the node or anyone below it matches, so matches keep their reporting line.
function branchMatches(node, query) {
  return `${node.name} ${node.role || node.title} ${node.unit}`.toLowerCase().includes(query.toLowerCase())
    || (node.reports || []).some((child) => branchMatches(child, query))
}

function OrgNode({ node, query, onSelect, selectedId, dnd }) {
  if (query && !branchMatches(node, query)) return null
  const isDragging = dnd?.draggingId === node.id
  const isBlocked = dnd?.draggingId && dnd.blockedIds.has(node.id)
  const isDropTarget = dnd?.overId === node.id && !isBlocked
  const classes = ['person-card', `accent-${node.color}`]
  if (selectedId === node.id) classes.push('person-card-selected')
  if (dnd?.enabled) classes.push('person-card-draggable')
  if (isDragging) classes.push('person-card-dragging')
  if (isDropTarget) classes.push('person-card-drop')
  if (isBlocked && !isDragging) classes.push('person-card-blocked')
  return (
    <div className="org-branch">
      <div
        className={classes.join(' ')}
        role="button"
        tabIndex={0}
        aria-pressed={selectedId === node.id}
        draggable={Boolean(dnd?.enabled)}
        onDragStart={(event) => dnd?.onDragStart(event, node)}
        onDragEnd={() => dnd?.onDragEnd()}
        onDragOver={(event) => {
          if (!dnd?.draggingId || isBlocked) return
          event.preventDefault()
          event.dataTransfer.dropEffect = 'move'
          if (dnd.overId !== node.id) dnd.onOver(node.id)
        }}
        onDragLeave={(event) => {
          if (dnd?.overId === node.id && !event.currentTarget.contains(event.relatedTarget)) dnd.onOver(null)
        }}
        onDrop={(event) => {
          if (!dnd?.draggingId || isBlocked) return
          event.preventDefault()
          dnd.onDrop(node)
        }}
        onClick={() => onSelect(node)}
        onKeyDown={(event) => {
          if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault()
            onSelect(node)
          }
        }}
      >
        <div className="person-top">
          <Avatar initials={node.initials} color={node.color} />
          <span className={`status-dot${node.vacant ? ' status-vacant' : ''}`} />
          {dnd?.enabled
            ? <span className="drag-handle" title="Drag onto another position to change who it reports to"><GripVertical size={14} /></span>
            : <button className="node-menu" aria-label="Position options" onClick={(event) => event.stopPropagation()}><Ellipsis size={15} /></button>}
        </div>
        <span className="person-name">{node.name}</span>
        <span className="person-role">{node.role}</span>
        <span className="person-unit"><span className="unit-mark" />{node.unit}</span>
        {isDropTarget && <span className="drop-hint">Drop to report here</span>}
      </div>
      {node.reports?.length > 0 && (
        <div className="org-children">
          {node.reports.map((child) => <OrgNode key={child.id} node={child} query={query} onSelect={onSelect} selectedId={selectedId} dnd={dnd} />)}
        </div>
      )}
    </div>
  )
}

function findNode(nodes, id) {
  for (const node of nodes) {
    if (node.id === id) return node
    const found = findNode(node.reports || [], id)
    if (found) return found
  }
  return null
}

function subtreeIds(node, ids = new Set()) {
  ids.add(node.id)
  for (const child of node.reports || []) subtreeIds(child, ids)
  return ids
}

function moveInTree(nodes, id, managerId) {
  const moving = findNode(nodes, id)
  if (!moving) return nodes
  const without = (list) => list.filter((node) => node.id !== id).map((node) => ({ ...node, reports: without(node.reports || []) }))
  const attach = (list) => list.map((node) => node.id === managerId
    ? { ...node, reports: [...(node.reports || []), moving] }
    : { ...node, reports: attach(node.reports || []) })
  return attach(without(nodes))
}

function PasswordField({ label, name, autoComplete, minLength }) {
  const [visible, setVisible] = useState(false)
  return (
    <label className="form-label auth-field">{label}
      <span className="input-shell">
        <Lock size={16} className="input-icon" />
        <input name={name} type={visible ? 'text' : 'password'} autoComplete={autoComplete} minLength={minLength} maxLength={128} required />
        <button type="button" className="input-toggle" onClick={() => setVisible(!visible)} aria-label={visible ? 'Hide password' : 'Show password'}>
          {visible ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </span>
    </label>
  )
}

function flattenPositions(nodes, manager = '—') {
  return nodes.flatMap((node) => [
    { ...node, manager },
    ...flattenPositions(node.reports || [], node.role || node.title),
  ])
}

function App() {
  const [activeNav, setActiveNav] = useState('Overview')
  const [query, setQuery] = useState('')
  const [selectedNode, setSelectedNode] = useState(null)
  const [showRequest, setShowRequest] = useState(false)
  const [showChangeRequest, setShowChangeRequest] = useState(false)
  const [requestNotice, setRequestNotice] = useState('')
  const [chart, setChart] = useState([])
  const [expanded, setExpanded] = useState(true)
  const [apiStatus, setApiStatus] = useState('checking')
  const [metrics, setMetrics] = useState(null)
  const [authInfo, setAuthInfo] = useState(null)
  const [user, setUser] = useState(null)
  const [csrfToken, setCsrfToken] = useState('')
  const [authLoading, setAuthLoading] = useState(true)
  const [authError, setAuthError] = useState('')
  const [authNotice, setAuthNotice] = useState('')
  const [inviteToken, setInviteToken] = useState(() => new URLSearchParams(window.location.search).get('invite'))
  const [inviteDetails, setInviteDetails] = useState(null)
  const [dataError, setDataError] = useState('')
  const [users, setUsers] = useState([])
  const [inviteUrl, setInviteUrl] = useState('')
  const [userNotice, setUserNotice] = useState('')
  const [changeRequests, setChangeRequests] = useState([])
  const [draggingId, setDraggingId] = useState(null)
  const [overId, setOverId] = useState(null)
  const [authBusy, setAuthBusy] = useState(false)
  const [tourOpen, setTourOpen] = useState(null)

  useEffect(() => {
    let active = true
    requestApi('/api/auth/session')
      .then((result) => {
        if (!active) return
        setAuthInfo(result)
        setUser(result.user)
        setCsrfToken(result.csrfToken || '')
      })
      .catch((error) => {
        if (active) setAuthError(`Could not connect to the API: ${error.message}`)
      })
      .finally(() => {
        if (active) setAuthLoading(false)
      })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!inviteToken || authLoading || user) return
    let active = true
    requestApi(`/api/auth/invitations/${inviteToken}`)
      .then((result) => {
        if (active) setInviteDetails(result)
      })
      .catch((error) => {
        if (active) setAuthError(error.message)
      })
    return () => { active = false }
  }, [inviteToken, authLoading, user])

  useEffect(() => {
    if (!user) return
    let active = true
    async function loadWorkspace() {
      try {
        const [chartResult, metricsResult, requestsResult] = await Promise.all([
          requestApi('/api/org-chart'),
          requestApi('/api/dashboard'),
          requestApi('/api/change-requests'),
        ])
        if (!active) return
        setChart(chartResult)
        setMetrics(metricsResult)
        setChangeRequests(requestsResult)
        setApiStatus('connected')
        setDataError('')
      } catch (error) {
        if (!active) return
        console.error('Could not load workspace data:', error)
        setDataError(error.message)
        setApiStatus('unavailable')
        if (error.status === 401) {
          setUser(null)
          setCsrfToken('')
        }
      }
    }
    loadWorkspace()
    return () => { active = false }
  }, [user])

  useEffect(() => {
    if (!user || user.role !== 'admin' || activeNav !== 'Settings') return
    let active = true
    requestApi('/api/auth/users')
      .then((result) => {
        if (active) setUsers(result)
      })
      .catch((error) => {
        if (active) setUserNotice(error.message)
      })
    return () => { active = false }
  }, [user, activeNav])

  const positionCount = useMemo(() => {
    const count = (nodes) => nodes.reduce((sum, node) => sum + 1 + count(node.reports || []), 0)
    return count(chart)
  }, [chart])
  const allPositions = useMemo(() => flattenPositions(chart), [chart])
  const departments = useMemo(() => [...new Set(allPositions.map((position) => position.unit))], [allPositions])
  const canEdit = user && ['admin', 'editor'].includes(user.role)
  const tourSteps = useMemo(() => getTourSteps({
    canEdit: ['admin', 'editor'].includes(user?.role),
    isAdmin: user?.role === 'admin',
  }), [user?.role])

  // Until it is opened or closed by hand, the tour shows itself to anyone who hasn't seen it.
  const showTour = user && (tourOpen ?? !hasSeenTour(user))

  function startTour() {
    setSelectedNode(null)
    setQuery('')
    setTourOpen(true)
  }

  const closeTour = useCallback(() => {
    setTourOpen(false)
    if (user) rememberTour(user)
  }, [user])

  async function handleAuthSubmit(event) {
    event.preventDefault()
    const form = Object.fromEntries(new FormData(event.currentTarget).entries())
    setAuthError('')
    setAuthNotice('')
    if ('confirmPassword' in form && form.password !== form.confirmPassword) {
      setAuthError('The passwords do not match.')
      return
    }
    setAuthBusy(true)
    try {
      if (inviteToken) {
        await requestApi('/api/auth/invitations/accept', {
          method: 'POST',
          body: JSON.stringify({ token: inviteToken, password: form.password }),
        })
        setInviteToken(null)
        setInviteDetails(null)
        window.history.replaceState({}, '', window.location.pathname)
        setAuthNotice('Account created. Sign in with your email and new password.')
        return
      }
      const path = authInfo?.setupRequired ? '/api/auth/setup' : '/api/auth/login'
      const payload = { email: form.email, password: form.password }
      const result = await requestApi(path, { method: 'POST', body: JSON.stringify(payload) })
      setAuthInfo({ setupRequired: false, user: result.user, csrfToken: result.csrfToken })
      setUser(result.user)
      setCsrfToken(result.csrfToken)
      setAuthError('')
    } catch (error) {
      setAuthError(error.message)
    } finally {
      setAuthBusy(false)
    }
  }

  async function movePosition(positionId, managerId) {
    const moving = findNode(chart, positionId)
    const manager = findNode(chart, managerId)
    if (!moving || !manager || subtreeIds(moving).has(managerId)) return
    const previous = chart
    setChart((current) => moveInTree(current, positionId, managerId))
    try {
      await requestApi(`/api/positions/${encodeURIComponent(positionId)}/manager`, {
        method: 'PATCH',
        body: JSON.stringify({ managerId }),
        csrfToken,
      })
      setRequestNotice({ message: `${moving.role} now reports to ${manager.role}.`, success: true })
    } catch (error) {
      setChart(previous)
      setRequestNotice({ message: `Could not move position: ${error.message}`, success: false })
    }
    window.setTimeout(() => setRequestNotice(null), 4500)
  }

  async function addPosition(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const title = form.get('title')?.toString().trim()
    const unit = form.get('unit')?.toString().trim()
    const managerTitle = form.get('manager')?.toString()
    if (!title || !unit) return
    try {
      const savedPosition = await requestApi('/api/positions', {
        method: 'POST',
        body: JSON.stringify({ title, unit, managerTitle }),
        csrfToken,
      })
      setChart((current) => attachPosition(current, savedPosition, managerTitle))
      setMetrics((current) => ({ ...current, vacancies: (current?.vacancies ?? 0) + 1 }))
      setApiStatus('connected')
      setRequestNotice({ message: 'Position saved to MySQL and added to the chart.', success: true })
    } catch (error) {
      console.error('Could not save position:', error)
      setRequestNotice({ message: error.message, success: false })
    }
    setShowRequest(false)
    window.setTimeout(() => setRequestNotice(null), 4500)
  }

  async function createChangeRequest(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    try {
      await requestApi('/api/change-requests', {
        method: 'POST',
        body: JSON.stringify({
          title: form.get('title')?.toString(),
          reason: form.get('reason')?.toString(),
          effectiveDate: form.get('effectiveDate')?.toString() || null,
        }),
        csrfToken,
      })
      setShowChangeRequest(false)
      setRequestNotice({ message: 'Change request saved.', success: true })
      try {
        setChangeRequests(await requestApi('/api/change-requests'))
        setDataError('')
      } catch (error) {
        console.error('Change request saved but list refresh failed:', error)
        setDataError(`Change request saved, but the list could not be refreshed: ${error.message}`)
      }
    } catch (error) {
      setRequestNotice({ message: error.message, success: false })
    }
    window.setTimeout(() => setRequestNotice(null), 4500)
  }

  async function signOut() {
    try {
      await requestApi('/api/auth/logout', { method: 'POST', csrfToken })
      setUser(null)
      setTourOpen(null)
      setCsrfToken('')
      setChart([])
      setMetrics(null)
      setAuthInfo({ setupRequired: false, user: null })
    } catch (error) {
      setAuthError(error.message)
    }
  }

  async function createInvitation(event) {
    event.preventDefault()
    const formElement = event.currentTarget
    const form = new FormData(formElement)
    try {
      const result = await requestApi('/api/auth/invitations', {
        method: 'POST',
        body: JSON.stringify({
          email: form.get('email')?.toString(),
          role: form.get('role')?.toString(),
        }),
        csrfToken,
      })
      setInviteUrl(result.invitationUrl)
      setUserNotice('Invitation link created. Share it securely; it expires in 48 hours.')
      formElement.reset()
    } catch (error) {
      setUserNotice(error.message)
    }
  }

  function attachPosition(nodes, position, managerTitle) {
    return nodes.map((node) => {
      if (node.title === managerTitle || node.role === managerTitle) {
        return { ...node, reports: [...node.reports, position] }
      }
      return { ...node, reports: attachPosition(node.reports || [], position, managerTitle) }
    })
  }

  const navigation = [
    { label: 'Overview', icon: LayoutDashboard },
    { label: 'Org chart', icon: GitBranch, count: String(positionCount) },
    { label: 'Departments', icon: Building2 },
    { label: 'Positions', icon: BriefcaseBusiness },
    { label: 'People', icon: Users },
  ]
  if (authLoading) {
    return <main className="auth-page"><section className="auth-card" aria-live="polite">Checking your sign-in…</section></main>
  }

  if (!user) {
    const acceptingInvite = Boolean(inviteToken)
    const registering = !acceptingInvite && authInfo?.setupRequired
    const authTitle = acceptingInvite
      ? 'Accept your invitation'
      : registering
        ? 'Create your workspace account'
        : 'Welcome back'
    const authSubtitle = acceptingInvite
      ? inviteDetails ? `Set a password for ${inviteDetails.email} to join as ${inviteDetails.role}.` : 'Checking your invitation…'
      : registering
        ? 'You are the first member, so this account will be the workspace administrator.'
        : 'Sign in to manage your organisation structure.'
    const newPassword = acceptingInvite || registering
    return (
      <main className="auth-page">
        <section className="auth-showcase" aria-hidden="true">
          <a href="/" className="brand auth-brand auth-brand-light">
            <span className="brand-mark"><Layers3 size={19} strokeWidth={2.2} /></span>
            <span className="brand-name">organize<span>.</span></span>
          </a>
          <div className="showcase-copy">
            <h2>Design your organisation, one box at a time.</h2>
            <p>Map reporting lines, track vacancies and plan structural change in a single shared workspace.</p>
          </div>
          <div className="showcase-chart">
            <div className="mini-node mini-root"><span className="mini-avatar">CEO</span><span><b>Chief Executive</b><small>Executive Office</small></span></div>
            <div className="mini-links"><i /><i /><i /></div>
            <div className="mini-row">
              <div className="mini-node"><span className="mini-avatar mini-blue">OP</span><span><b>Operations</b><small>12 roles</small></span></div>
              <div className="mini-node"><span className="mini-avatar mini-orange">FN</span><span><b>Finance</b><small>6 roles</small></span></div>
              <div className="mini-node mini-vacant"><span className="mini-avatar mini-empty">+</span><span><b>Head of Sales</b><small>Vacant</small></span></div>
            </div>
          </div>
          <ul className="showcase-points">
            <li><GitBranch size={15} /> Drag and drop reporting lines</li>
            <li><ShieldCheck size={15} /> Role-based access for your team</li>
            <li><Activity size={15} /> Live headcount and vacancy insights</li>
          </ul>
        </section>
        <section className="auth-panel">
          <div className="auth-card">
            <a href="/" className="brand auth-brand auth-brand-mobile">
              <span className="brand-mark"><Layers3 size={19} strokeWidth={2.2} /></span>
              <span className="brand-name">organize<span>.</span></span>
            </a>
            {registering && <span className="auth-pill"><Sparkles size={13} /> New workspace</span>}
            <div className="auth-heading">
              <h1>{authTitle}</h1>
              <p>{authSubtitle}</p>
            </div>
            {authError && <p className="auth-message auth-error" role="alert">{authError}</p>}
            {authNotice && <p className="auth-message" role="status">{authNotice}</p>}
            {authInfo && (!acceptingInvite || inviteDetails) && (
              <form className="auth-form" onSubmit={handleAuthSubmit}>
                {!acceptingInvite && (
                  <label className="form-label auth-field">Work email
                    <span className="input-shell">
                      <Mail size={16} className="input-icon" />
                      <input name="email" type="email" autoComplete="email" placeholder="you@company.com" required maxLength={254} />
                    </span>
                  </label>
                )}
                <PasswordField label={newPassword ? 'Create password' : 'Password'} name="password" autoComplete={newPassword ? 'new-password' : 'current-password'} minLength={newPassword ? 12 : undefined} />
                {newPassword && <PasswordField label="Confirm password" name="confirmPassword" autoComplete="new-password" minLength={12} />}
                {newPassword && <p className="auth-hint">Use at least 12 characters.</p>}
                <button className="button button-primary auth-submit" type="submit" disabled={authBusy || (acceptingInvite && !inviteDetails)}>
                  {authBusy ? 'Please wait…' : acceptingInvite ? 'Join workspace' : registering ? 'Create account' : 'Sign in'}
                  {!authBusy && <ArrowRight size={16} />}
                </button>
              </form>
            )}
            {!authInfo && !authError && <p className="auth-message">The authentication service is unavailable. Try again shortly.</p>}
            <p className="auth-footnote">{registering ? 'Teammates can be invited from Settings once you are in.' : 'Access is limited to invited organisation members.'}</p>
          </div>
        </section>
      </main>
    )
  }

  const pageDetails = {
    Overview: [`Welcome back, ${user.email}`, 'Here’s what’s happening across your organisation today.'],
    'Org chart': ['Organisation chart', `Explore positions and reporting lines across ${user.tenantName}.`],
    Departments: ['Departments', 'Browse the teams and organisational units in your structure.'],
    Positions: ['Positions', 'Manage approved roles, vacancies, and reporting relationships.'],
    People: ['People', 'See employees assigned to positions in your organisation.'],
    'Change requests': ['Change requests', 'Track structural changes awaiting review or approval.'],
    Analytics: ['Organisation analytics', 'A snapshot of headcount and reporting structure.'],
    Settings: ['Workspace settings', 'Organisation profile and workspace configuration.'],
  }
  const [pageTitle, pageSubtitle] = pageDetails[activeNav] || pageDetails.Overview
  const draggingNode = draggingId ? findNode(chart, draggingId) : null
  const dnd = {
    enabled: canEdit,
    draggingId,
    overId,
    blockedIds: draggingNode ? subtreeIds(draggingNode) : new Set(),
    onDragStart(event, node) {
      event.dataTransfer.effectAllowed = 'move'
      event.dataTransfer.setData('text/plain', node.id)
      setDraggingId(node.id)
    },
    onDragEnd() {
      setDraggingId(null)
      setOverId(null)
    },
    onOver: setOverId,
    onDrop(target) {
      const id = draggingId
      setDraggingId(null)
      setOverId(null)
      if (id && id !== target.id) movePosition(id, target.id)
    },
  }
  const selectedManager = selectedNode ? allPositions.find((position) => position.id === selectedNode.id)?.manager : null

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a href="/" className="brand">
          <span className="brand-mark"><Layers3 size={19} strokeWidth={2.2} /></span>
          <span className="brand-name">organize<span>.</span></span>
        </a>
        <button className="workspace-switch">
          <span className="workspace-logo">{user.tenantName.slice(0, 1).toUpperCase()}</span>
          <span className="workspace-copy"><strong>{user.tenantName}</strong><small>Workspace</small></span>
          <ChevronDown size={15} className="muted-icon" />
        </button>
        <div className="nav-label">WORKSPACE</div>
        <nav className="primary-nav" aria-label="Main navigation">
          {navigation.map(({ label, icon: Icon, count }) => (
          <button key={label} title={label} aria-label={label} aria-current={activeNav === label ? 'page' : undefined} className={`nav-item${activeNav === label ? ' nav-active' : ''}`} onClick={() => setActiveNav(label)}>
              <Icon size={17} strokeWidth={1.8} /><span>{label}</span>{count && <span className="nav-count">{count}</span>}
            </button>
          ))}
        </nav>
        <div className="nav-label nav-label-spaced">MANAGE</div>
        <nav className="primary-nav" aria-label="Management navigation">
          <button title="Change requests" aria-label="Change requests" aria-current={activeNav === 'Change requests' ? 'page' : undefined} className={`nav-item${activeNav === 'Change requests' ? ' nav-active' : ''}`} onClick={() => setActiveNav('Change requests')}>
            <FileText size={17} strokeWidth={1.8} /><span>Change requests</span>{metrics?.pendingRequests > 0 && <span className="nav-badge">{metrics.pendingRequests}</span>}
          </button>
          <button title="Analytics" aria-label="Analytics" aria-current={activeNav === 'Analytics' ? 'page' : undefined} className={`nav-item${activeNav === 'Analytics' ? ' nav-active' : ''}`} onClick={() => setActiveNav('Analytics')}><Activity size={17} strokeWidth={1.8} /><span>Analytics</span></button>
          <button title="Settings" aria-label="Settings" aria-current={activeNav === 'Settings' ? 'page' : undefined} className={`nav-item${activeNav === 'Settings' ? ' nav-active' : ''}`} onClick={() => setActiveNav('Settings')}><Settings2 size={17} strokeWidth={1.8} /><span>Settings</span></button>
        </nav>
        <div className="sidebar-bottom">
          <button type="button" className="help-card" onClick={startTour}><span className="help-icon"><CircleHelp size={17} /></span><strong>Need a hand?</strong><span>Take the guided tour</span><ArrowRight size={15} className="help-arrow" /></button>
          <button className="profile-button" onClick={signOut} title="Sign out"><Avatar initials={user.email.slice(0, 2).toUpperCase()} color="navy" small /><span className="profile-copy"><strong>{user.email}</strong><small>{user.role} · Sign out</small></span><Ellipsis size={17} className="muted-icon" /></button>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumbs"><span>Workspace</span><ChevronRight size={14} /><strong>{activeNav}</strong></div>
          <div className="topbar-actions">
            <label className="global-search"><Search size={16} /><input placeholder="Search anything..." /><kbd><Command size={11} /> K</kbd></label>
            <button className="icon-button notification-button" aria-label="Notifications"><Bell size={18} /><i /></button>
            <span className="topbar-divider" />
            <button className="topbar-help" onClick={startTour} aria-label="Help: take the guided tour"><CircleHelp size={16} /> Help</button>
          </div>
        </header>

        <div className="page-content">
          {authError && <p className="data-error" role="alert">{authError}</p>}
          {dataError && <p className="data-error" role="alert">Workspace data could not be loaded: {dataError}</p>}
          <section className="welcome-row">
            <div>
              <div className="eyebrow"><span className="eyebrow-dot" /> {activeNav === 'Overview' ? 'ORGANISATION OVERVIEW' : `${user.tenantName.toUpperCase()} · WORKSPACE`}</div>
              <h1>{pageTitle}</h1>
              <p className="welcome-subtitle">{pageSubtitle}</p>
            </div>
            {canEdit && <div className="welcome-actions">
                {(activeNav === 'Overview' || activeNav === 'Change requests') && <button className="button button-outline" onClick={() => setShowChangeRequest(true)}><FileText size={15} /> New change request</button>}
                {(activeNav === 'Overview' || activeNav === 'Positions' || activeNav === 'Org chart') && <button className="button button-primary" onClick={() => setShowRequest(true)}><Plus size={17} /> Add position</button>}
            </div>}
          </section>

          {activeNav === 'Overview' && <section className="stat-grid" aria-label="Organisation metrics">
            <article className="stat-card">
              <div className="stat-head"><span>Total headcount</span><span className="stat-icon stat-violet"><Users size={17} /></span></div>
              <div className="stat-number">{metrics?.headcount ?? 0}</div>
              <div className="stat-foot"><span>Assigned employees</span></div>
            </article>
            <article className="stat-card">
              <div className="stat-head"><span>Active departments</span><span className="stat-icon stat-blue"><Building2 size={17} /></span></div>
              <div className="stat-number">{metrics?.activeUnits ?? 0}</div>
              <div className="stat-foot"><span>Active units</span></div>
            </article>
            <article className="stat-card">
              <div className="stat-head"><span>Open positions</span><span className="stat-icon stat-orange"><BriefcaseBusiness size={17} /></span></div>
              <div className="stat-number">{metrics?.vacancies ?? 0}</div>
              <div className="stat-foot"><span>Vacant positions</span></div>
            </article>
            <article className="stat-card">
              <div className="stat-head"><span>Pending approvals</span><span className="stat-icon stat-green"><Clock3 size={17} /></span></div>
              <div className="stat-number">{metrics?.pendingRequests ?? 0}</div>
              <div className="stat-foot"><span>Pending requests</span></div>
            </article>
          </section>}

          {activeNav === 'Overview' && <section className="content-grid">
            <article className="panel chart-panel">
              <div className="panel-heading">
                <div><div className="panel-title">Organisation structure</div><div className="panel-subtitle">A live view of your reporting structure</div></div>
                <div className="panel-actions">{canEdit && <button className="button button-quiet" onClick={() => setShowRequest(true)}><Plus size={15} /> Add position</button>}<button className="button button-outline" onClick={() => setActiveNav('Org chart')}>View full chart <ArrowRight size={14} /></button><button className="icon-button panel-more" aria-label="More chart options"><Ellipsis size={18} /></button></div>
              </div>
              <div className="chart-toolbar">
                <label className="chart-search"><Search size={15} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a person or position..." /></label>
                <div className="chart-tools"><button className="chart-tool" onClick={() => setQuery('')}><SlidersHorizontal size={15} /> Filter <ChevronDown size={13} /></button><span className="view-divider" /><button className="zoom-button" aria-label="Zoom out">−</button><span className="zoom-label">100%</span><button className="zoom-button" aria-label="Zoom in">+</button><button className="zoom-button fit-button" onClick={() => setExpanded(!expanded)} aria-label="Toggle chart layout"><Sparkles size={14} /></button></div>
              </div>
              <div className={`org-chart${expanded ? '' : ' chart-compact'}${draggingId ? ' is-dragging' : ''}`}>
                {chart.length
                  ? chart.map((node) => <OrgNode key={node.id} node={node} query={query} onSelect={setSelectedNode} selectedId={selectedNode?.id} dnd={dnd} />)
                  : <div className="empty-state">No positions have been added to this organisation.</div>}
              </div>
              <div className="chart-footer"><span><span className={apiStatus === 'connected' ? 'live-dot' : 'demo-dot'} /> {apiStatus === 'connected' ? 'Database connected' : 'Data unavailable'}</span><button onClick={() => setActiveNav('Org chart')}>Open chart workspace <ArrowRight size={14} /></button></div>
            </article>

            <div className="right-column">
              <article className="panel activity-panel">
                <div className="panel-heading compact-heading"><div><div className="panel-title">Recent activity</div><div className="panel-subtitle">The latest changes in your organisation</div></div><button className="icon-button panel-more" aria-label="More activity options"><Ellipsis size={18} /></button></div>
                <div className="activity-list">
                  {changeRequests.length
                    ? changeRequests.slice(0, 3).map((request) => (
                      <div className="activity-item" key={request.id}><div className="activity-copy"><strong>{request.title}</strong><span>Requested by {request.requestedBy}</span><small>{request.status}</small></div></div>
                    ))
                    : <div className="empty-state">No recent requests.</div>}
                </div>
                <button className="activity-link" onClick={() => setActiveNav('Change requests')}>View all activity <ArrowRight size={14} /></button>
              </article>
              <article className="approval-card">
                <div className="approval-top"><span className="approval-icon"><ShieldCheck size={18} /></span><span className="approval-tag">WORKSPACE STATUS</span></div>
                <div className="approval-title">{metrics?.pendingRequests ?? 0} pending requests</div>
                <p>Requests are visible to signed-in workspace members.</p>
                <div className="approval-bottom"><span>{user.role} access</span><button onClick={() => setActiveNav('Change requests')}>View requests <ArrowRight size={14} /></button></div>
              </article>
            </div>
          </section>}

          {activeNav === 'Overview' && <section className="bottom-grid">
            <article className="panel vacancy-panel">
              <div className="panel-heading compact-heading"><div><div className="panel-title">Open positions</div><div className="panel-subtitle">Roles waiting to be filled</div></div><button className="text-link" onClick={() => setActiveNav('Positions')}>View all <ArrowRight size={14} /></button></div>
              <div className="vacancy-table">
                <div className="table-head"><span>POSITION</span><span>DEPARTMENT</span><span>STATUS</span><span /></div>
                {allPositions.filter((position) => position.vacant).slice(0, 3).map((position) => <div className="table-row" key={position.id}><span className="role-cell"><span className="role-square"><BriefcaseBusiness size={14} /></span><strong>{position.role}</strong></span><span>{position.unit}</span><span>—</span><span className="priority priority-high">Vacant</span></div>)}
                {!allPositions.some((position) => position.vacant) && <div className="empty-state">No vacant positions.</div>}
              </div>
            </article>
            <article className="panel insight-panel"><div className="insight-top"><span className="insight-icon"><Sparkles size={16} /></span><span>STRUCTURE SUMMARY</span></div><p>Your organisation has <strong>{positionCount} positions</strong> across <strong>{departments.length} departments</strong>.</p><div className="insight-bottom"><span>Based on current workspace data</span><button onClick={() => setActiveNav('Analytics')}>Explore <ArrowRight size={13} /></button></div></article>
          </section>}
          {activeNav === 'Org chart' && <section className="panel chart-panel chart-workspace">
            <div className="panel-heading">
              <div><div className="panel-title">Reporting structure</div><div className="panel-subtitle">{positionCount} positions · {departments.length} departments</div></div>
              <div className="panel-actions">{canEdit && <button className="button button-quiet" onClick={() => setShowRequest(true)}><Plus size={15} /> Add position</button>}<button className="button button-outline" onClick={() => setExpanded(!expanded)}><Sparkles size={14} /> {expanded ? 'Compact view' : 'Expand view'}</button></div>
            </div>
            <div className="chart-toolbar">
              <label className="chart-search"><Search size={15} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a person or position..." /></label>
              <div className="chart-tools"><button className="chart-tool" onClick={() => setQuery('')}><SlidersHorizontal size={15} /> Clear search</button><span className="view-divider" /><span className="chart-status"><span className={apiStatus === 'connected' ? 'live-dot' : 'demo-dot'} /> {apiStatus === 'connected' ? 'Database connected' : 'Data unavailable'}</span></div>
            </div>
            {canEdit && <div className="dnd-banner"><Move size={14} /> Drag a position card onto another card to change who it reports to.</div>}
            <div className={`org-chart chart-workspace-canvas${expanded ? '' : ' chart-compact'}${draggingId ? ' is-dragging' : ''}`}>
              {chart.length
                ? chart.map((node) => <OrgNode key={node.id} node={node} query={query} onSelect={setSelectedNode} selectedId={selectedNode?.id} dnd={dnd} />)
                : <div className="empty-state">No positions have been added to this organisation.</div>}
            </div>
          </section>}
          {['Departments', 'Positions', 'People'].includes(activeNav) && <section className="panel data-page">
            <div className="panel-heading"><div><div className="panel-title">{activeNav} directory</div><div className="panel-subtitle">{activeNav === 'Departments' ? `${departments.length} departments in the current structure` : activeNav === 'Positions' ? `${allPositions.length} positions in the current structure` : `${allPositions.filter((position) => !position.vacant).length} assigned employees`}</div></div><label className="chart-search directory-search"><Search size={15} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={`Search ${activeNav.toLowerCase()}...`} /></label></div>
            {activeNav === 'Departments' && <div className="directory-list">{departments.filter((unit) => !query || unit.toLowerCase().includes(query.toLowerCase())).map((unit) => {
              const unitPositions = allPositions.filter((position) => position.unit === unit)
              return <button className="directory-row" key={unit} onClick={() => { setActiveNav('Positions'); setQuery(unit) }}><span className="directory-icon"><Building2 size={16} /></span><span className="directory-main"><strong>{unit}</strong><small>{unitPositions.length} positions · {unitPositions.filter((position) => !position.vacant).length} filled</small></span><ArrowRight size={15} /></button>
            })}</div>}
            {activeNav === 'Positions' && <div className="directory-table"><div className="directory-table-head"><span>POSITION</span><span>DEPARTMENT</span><span>REPORTS TO</span><span>STATUS</span></div>{allPositions.filter((position) => `${position.role} ${position.unit} ${position.manager}`.toLowerCase().includes(query.toLowerCase())).map((position) => <div className="directory-table-row" key={position.id}><span><strong>{position.role}</strong><small>{position.name}</small></span><span>{position.unit}</span><span>{position.manager}</span><span><i className={`directory-status${position.vacant ? ' is-vacant' : ''}`} />{position.vacant ? 'Vacant' : 'Filled'}</span></div>)}</div>}
            {activeNav === 'People' && <div className="directory-table"><div className="directory-table-head people-table-head"><span>EMPLOYEE</span><span>POSITION</span><span>DEPARTMENT</span></div>{allPositions.filter((position) => !position.vacant && `${position.name} ${position.role} ${position.unit}`.toLowerCase().includes(query.toLowerCase())).map((person) => <div className="directory-table-row people-table-row" key={person.id}><span className="directory-person"><Avatar initials={person.initials} color={person.color} small /><span><strong>{person.name}</strong><small>Active employee</small></span></span><span>{person.role}</span><span>{person.unit}</span></div>)}</div>}
          </section>}
          {activeNav === 'Change requests' && <section className="panel data-page">
            <div className="panel-heading"><div><div className="panel-title">Change requests</div><div className="panel-subtitle">Requests recorded in this workspace</div></div><span className="nav-badge">{changeRequests.length}</span></div>
            {dataError && <p className="data-error" role="alert">{dataError}</p>}
            <div className="request-list">{changeRequests.length
              ? changeRequests.map((request) => <article className="request-row" key={request.id}><span className="request-icon"><FileText size={17} /></span><span className="directory-main"><strong>{request.title}</strong><small>{request.reason || request.type} · Requested by {request.requestedBy}</small></span><span className="request-status">{request.status}</span><time>{request.createdAt ? new Date(request.createdAt).toLocaleDateString() : '—'}</time></article>)
              : <div className="empty-state">No change requests have been recorded.</div>}</div>
          </section>}
          {activeNav === 'Analytics' && <section className="analytics-grid">
            <article className="panel analytics-card"><span className="analytics-icon stat-violet"><Users size={17} /></span><span>Total headcount</span><strong>{metrics?.headcount ?? 0}</strong><small>Assigned employees</small></article>
            <article className="panel analytics-card"><span className="analytics-icon stat-orange"><BriefcaseBusiness size={17} /></span><span>Open positions</span><strong>{metrics?.vacancies ?? 0}</strong><small>Unfilled positions</small></article>
            <article className="panel analytics-card"><span className="analytics-icon stat-blue"><Building2 size={17} /></span><span>Departments</span><strong>{metrics?.activeUnits ?? departments.length}</strong><small>Active organisational units</small></article>
            <article className="panel analytics-card"><span className="analytics-icon stat-green"><GitBranch size={17} /></span><span>Reporting depth</span><strong>{Math.max(0, ...allPositions.map((position) => position.manager === '—' ? 1 : 2))} levels</strong><small>From the current chart view</small></article>
          </section>}
          {activeNav === 'Settings' && <section className="panel settings-page">
            <div className="panel-heading"><div><div className="panel-title">Organisation profile</div><div className="panel-subtitle">Workspace and access information</div></div></div>
            <div className="settings-fields"><label>Organisation name<input value={user.tenantName} readOnly /></label><label>Signed-in account<input value={user.email} readOnly /></label><label>Access role<input value={user.role} readOnly /></label><label>Data connection<input value={apiStatus === 'connected' ? 'Connected' : 'Unavailable'} readOnly /></label></div>
            <div className="settings-note"><ShieldCheck size={16} /> API access is protected by signed-in accounts and role permissions.</div>
            {user.role === 'admin' && <section>
              <div className="panel-heading"><div><div className="panel-title">Workspace members</div><div className="panel-subtitle">Invitations expire after 48 hours; share links securely.</div></div></div>
              {userNotice && <p className="auth-message" role="status">{userNotice}</p>}
              <form className="invite-form" onSubmit={createInvitation}>
                <label className="form-label">Email<input type="email" name="email" required maxLength={254} /></label>
                <label className="form-label">Role<select name="role"><option value="viewer">Viewer</option><option value="editor">Editor</option><option value="admin">Admin</option></select></label>
                <button className="button button-primary" type="submit">Create invite</button>
              </form>
              {inviteUrl && <p className="invite-url"><a href={inviteUrl}>{inviteUrl}</a></p>}
              <div className="account-list">{users.map((account) => <div className="account-row" key={account.id}><span>{account.email}</span><span className="account-role">{account.role} · {account.status}</span></div>)}</div>
            </section>}
          </section>}
          <footer className="page-footer"><span>© 2024 Organize. All rights reserved.</span><span><span className="live-dot" /> All systems operational</span></footer>
        </div>
      </main>

      {showTour && <Tour steps={tourSteps} onNavigate={setActiveNav} onClose={closeTour} />}

      {selectedNode && <aside className="detail-drawer"><button className="drawer-close" onClick={() => setSelectedNode(null)} aria-label="Close position details"><X size={18} /></button><div className="drawer-eyebrow">POSITION DETAILS</div><Avatar initials={selectedNode.initials} color={selectedNode.color} /><h2>{selectedNode.role}</h2><p>{selectedNode.name}</p><div className="drawer-field"><span>Department</span><strong>{selectedNode.unit}</strong></div><div className="drawer-field"><span>Status</span><strong>{selectedNode.vacant ? 'Vacant' : 'Filled'}</strong></div><div className="drawer-field"><span>Reports to</span><strong>{selectedManager || '—'}</strong></div>{canEdit && findNode(chart, selectedNode.id) && <label className="form-label drawer-move">Move under<select value="" onChange={(event) => { if (event.target.value) movePosition(selectedNode.id, event.target.value) }}><option value="">Choose a manager…</option>{allPositions.filter((position) => !subtreeIds(findNode(chart, selectedNode.id)).has(position.id)).map((position) => <option key={position.id} value={position.id}>{position.role}</option>)}</select></label>}<button className="button button-outline drawer-button" onClick={() => setSelectedNode(null)}>View position</button></aside>}

      {showRequest && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowRequest(false) }}><form className="request-modal" onSubmit={addPosition}><div className="modal-heading"><div><span className="modal-eyebrow">STRUCTURE CHANGE</span><h2>Create a position</h2><p>Add a role to your organisation structure.</p></div><button type="button" className="icon-button" onClick={() => setShowRequest(false)} aria-label="Close"><X size={18} /></button></div><label className="form-label">Position title<input name="title" maxLength={150} required /></label><label className="form-label">Department<input name="unit" maxLength={150} required /></label><label className="form-label">Reporting to<select name="manager" required>{allPositions.filter((position) => !position.vacant).map((position) => <option key={position.id} value={position.role}>{position.role}</option>)}</select></label><div className="modal-note"><ShieldCheck size={16} /> The position will be saved in the organisation database.</div><div className="modal-actions"><button type="button" className="button button-outline" onClick={() => setShowRequest(false)}>Cancel</button><button className="button button-primary" type="submit"><Plus size={15} /> Create position</button></div></form></div>}
      {showChangeRequest && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowChangeRequest(false) }}><form className="request-modal" onSubmit={createChangeRequest}><div className="modal-heading"><div><span className="modal-eyebrow">STRUCTURE CHANGE</span><h2>New change request</h2><p>Record a change for your workspace.</p></div><button type="button" className="icon-button" onClick={() => setShowChangeRequest(false)} aria-label="Close"><X size={18} /></button></div><label className="form-label">Request title<input name="title" maxLength={200} required /></label><label className="form-label">Reason<textarea name="reason" rows="4" maxLength={5000} /></label><label className="form-label">Effective date<input name="effectiveDate" type="date" /></label><div className="modal-actions"><button type="button" className="button button-outline" onClick={() => setShowChangeRequest(false)}>Cancel</button><button className="button button-primary" type="submit"><Plus size={15} /> Save request</button></div></form></div>}
      {requestNotice && <div className={`toast${requestNotice.success ? '' : ' toast-error'}`}><span>{requestNotice.success ? <Check size={15} /> : <CircleHelp size={15} />}</span> {requestNotice.message}</div>}
    </div>
  )
}

export default App
