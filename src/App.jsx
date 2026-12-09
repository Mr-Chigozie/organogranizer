import { useEffect, useMemo, useState } from 'react'
import {
  Activity, ArrowDown, ArrowDownRight, ArrowRight, Bell, BriefcaseBusiness,
  Building2, Check, ChevronDown, ChevronRight, CircleHelp,
  Clock3, Command, Ellipsis, FileText, GitBranch, Layers3,
  LayoutDashboard, Plus, Search, Settings2, ShieldCheck, SlidersHorizontal,
  Sparkles, Users, X,
} from 'lucide-react'

const initialLeaders = [
  { id: 'ceo', name: 'Sarah Cole', role: 'Chief Executive Officer', unit: 'Executive Office', initials: 'SC', color: 'violet', reports: [
    { id: 'coo', name: 'David Mensah', role: 'Chief Operating Officer', unit: 'Operations', initials: 'DM', color: 'blue', reports: [
      { id: 'sales', name: 'Amara Okafor', role: 'Head of Sales', unit: 'Sales', initials: 'AO', color: 'orange', reports: [] },
      { id: 'ops', name: 'James Walker', role: 'Head of Operations', unit: 'Operations', initials: 'JW', color: 'green', reports: [] },
    ] },
    { id: 'cfo', name: 'Ngozi Eze', role: 'Chief Financial Officer', unit: 'Finance', initials: 'NE', color: 'pink', reports: [
      { id: 'finance', name: 'Michael Chen', role: 'Finance Manager', unit: 'Finance', initials: 'MC', color: 'teal', reports: [] },
      { id: 'procurement', name: 'Vacant position', role: 'Head of Procurement', unit: 'Procurement', initials: '+', color: 'empty', reports: [], vacant: true },
    ] },
  ] },
]

const activities = [
  { initials: 'AO', color: 'orange', title: 'Created a new position', detail: 'Business Development Manager · Sales', time: '18 min ago', icon: Plus },
  { initials: 'DM', color: 'blue', title: 'Updated reporting line', detail: 'Regional Operations · 2 positions affected', time: '2 hours ago', icon: GitBranch },
  { initials: 'SC', color: 'violet', title: 'Published Structure v12', detail: 'Approved by Sarah Cole', time: 'Yesterday', icon: Check },
]

function Avatar({ initials, color = 'violet', small = false }) {
  return <span className={`avatar avatar-${color}${small ? ' avatar-small' : ''}`}>{initials}</span>
}

function OrgNode({ node, query, onSelect, selectedId }) {
  if (query && !`${node.name} ${node.role} ${node.unit}`.toLowerCase().includes(query.toLowerCase())) return null
  return (
    <div className="org-branch">
      <div
        className={`person-card${selectedId === node.id ? ' person-card-selected' : ''}`}
        role="button"
        tabIndex={0}
        aria-pressed={selectedId === node.id}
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
          <button className="node-menu" aria-label="Position options" onClick={(event) => event.stopPropagation()}><Ellipsis size={15} /></button>
        </div>
        <span className="person-name">{node.name}</span>
        <span className="person-role">{node.role}</span>
        <span className="person-unit"><span className="unit-mark" />{node.unit}</span>
      </div>
      {node.reports?.length > 0 && (
        <div className="org-children">
          {node.reports.map((child) => <OrgNode key={child.id} node={child} query={query} onSelect={onSelect} selectedId={selectedId} />)}
        </div>
      )}
    </div>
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
  const [requestNotice, setRequestNotice] = useState('')
  const [chart, setChart] = useState(initialLeaders)
  const [expanded, setExpanded] = useState(true)
  const [apiStatus, setApiStatus] = useState('demo')
  const [metrics, setMetrics] = useState(null)

  useEffect(() => {
    let active = true
    async function loadWorkspace() {
      const results = await Promise.allSettled([
        fetch('/api/org-chart').then(async (response) => {
          if (!response.ok) throw new Error(`Org chart request failed (${response.status})`)
          return response.json()
        }),
        fetch('/api/dashboard').then(async (response) => {
          if (!response.ok) throw new Error(`Dashboard request failed (${response.status})`)
          return response.json()
        }),
      ])
      if (!active) return
      const [chartResult, metricsResult] = results
      if (chartResult.status === 'fulfilled' && chartResult.value.length) {
        setChart(chartResult.value)
        setApiStatus('connected')
      } else {
        if (chartResult.status === 'rejected') console.error('Could not load org chart:', chartResult.reason)
        setApiStatus('demo')
      }
      if (metricsResult.status === 'fulfilled') setMetrics(metricsResult.value)
      else console.error('Could not load dashboard metrics:', metricsResult.reason)
    }
    loadWorkspace()
    return () => { active = false }
  }, [])

  const positionCount = useMemo(() => {
    const count = (nodes) => nodes.reduce((sum, node) => sum + 1 + count(node.reports || []), 0)
    return count(chart)
  }, [chart])
  const allPositions = useMemo(() => flattenPositions(chart), [chart])
  const departments = useMemo(() => [...new Set(allPositions.map((position) => position.unit))], [allPositions])

  async function addPosition(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const title = form.get('title')?.toString().trim()
    const unit = form.get('unit')?.toString().trim()
    const managerTitle = form.get('manager')?.toString()
    if (!title || !unit) return
    const newPosition = { id: `new-${Date.now()}`, name: 'Vacant position', title, role: title, unit, initials: '+', color: 'empty', reports: [], vacant: true }
    try {
      const response = await fetch('/api/positions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, unit, managerTitle }),
      })
      if (!response.ok) {
        const result = await response.json()
        throw new Error(result.error || `Position could not be saved (${response.status})`)
      }
      const savedPosition = await response.json()
      setChart((current) => attachPosition(current, savedPosition, managerTitle))
      setMetrics((current) => ({ ...current, vacancies: (current?.vacancies ?? 18) + 1 }))
      setApiStatus('connected')
      setRequestNotice({ message: 'Position saved to MySQL and added to the chart.', success: true })
    } catch (error) {
      console.error('Could not save position:', error)
      if (error instanceof TypeError) {
        setChart((current) => attachPosition(current, newPosition, managerTitle))
        setMetrics((current) => ({ ...current, vacancies: (current?.vacancies ?? 18) + 1 }))
        setApiStatus('demo')
        setRequestNotice({ message: 'Demo only — API unavailable. Position is not saved.', success: false })
      } else {
        setRequestNotice({ message: error.message, success: false })
      }
    }
    setShowRequest(false)
    window.setTimeout(() => setRequestNotice(null), 4500)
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
  const pageDetails = {
    Overview: ['Good morning, Jordan ✳', 'Here’s what’s happening across your organisation today.'],
    'Org chart': ['Organisation chart', 'Explore positions and reporting lines across Pyrich Group.'],
    Departments: ['Departments', 'Browse the teams and organisational units in your structure.'],
    Positions: ['Positions', 'Manage approved roles, vacancies, and reporting relationships.'],
    People: ['People', 'See employees assigned to positions in your organisation.'],
    'Change requests': ['Change requests', 'Track structural changes awaiting review or approval.'],
    Analytics: ['Organisation analytics', 'A snapshot of headcount and reporting structure.'],
    Settings: ['Workspace settings', 'Organisation profile and workspace configuration.'],
  }
  const [pageTitle, pageSubtitle] = pageDetails[activeNav] || pageDetails.Overview

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a href="#" className="brand">
          <span className="brand-mark"><Layers3 size={19} strokeWidth={2.2} /></span>
          <span className="brand-name">organize<span>.</span></span>
        </a>
        <button className="workspace-switch">
          <span className="workspace-logo">P</span>
          <span className="workspace-copy"><strong>Pyrich Group</strong><small>Workspace</small></span>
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
            <FileText size={17} strokeWidth={1.8} /><span>Change requests</span><span className="nav-badge">7</span>
          </button>
          <button title="Analytics" aria-label="Analytics" aria-current={activeNav === 'Analytics' ? 'page' : undefined} className={`nav-item${activeNav === 'Analytics' ? ' nav-active' : ''}`} onClick={() => setActiveNav('Analytics')}><Activity size={17} strokeWidth={1.8} /><span>Analytics</span></button>
          <button title="Settings" aria-label="Settings" aria-current={activeNav === 'Settings' ? 'page' : undefined} className={`nav-item${activeNav === 'Settings' ? ' nav-active' : ''}`} onClick={() => setActiveNav('Settings')}><Settings2 size={17} strokeWidth={1.8} /><span>Settings</span></button>
        </nav>
        <div className="sidebar-bottom">
          <div className="help-card"><span className="help-icon"><CircleHelp size={17} /></span><strong>Need a hand?</strong><span>Visit our help centre</span><ArrowRight size={15} className="help-arrow" /></div>
          <button className="profile-button"><Avatar initials="JD" color="navy" small /><span className="profile-copy"><strong>Jordan Davis</strong><small>Administrator</small></span><Ellipsis size={17} className="muted-icon" /></button>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumbs"><span>Workspace</span><ChevronRight size={14} /><strong>{activeNav}</strong></div>
          <div className="topbar-actions">
            <label className="global-search"><Search size={16} /><input placeholder="Search anything..." /><kbd><Command size={11} /> K</kbd></label>
            <button className="icon-button notification-button" aria-label="Notifications"><Bell size={18} /><i /></button>
            <span className="topbar-divider" />
            <button className="topbar-help"><CircleHelp size={16} /> Help</button>
          </div>
        </header>

        <div className="page-content">
          <section className="welcome-row">
            <div>
              <div className="eyebrow"><span className="eyebrow-dot" /> {activeNav === 'Overview' ? 'MONDAY, OCTOBER 21, 2024' : 'PYRICH GROUP · WORKSPACE'}</div>
              <h1>{pageTitle}</h1>
              <p className="welcome-subtitle">{pageSubtitle}</p>
            </div>
            {activeNav === 'Overview' || activeNav === 'Change requests'
              ? <button className="button button-primary" onClick={() => setShowRequest(true)}><Plus size={17} /> New change request</button>
              : activeNav === 'Positions' || activeNav === 'Org chart'
                ? <button className="button button-primary" onClick={() => setShowRequest(true)}><Plus size={17} /> Add position</button>
                : null}
          </section>

          {activeNav === 'Overview' && <section className="stat-grid" aria-label="Organisation metrics">
            <article className="stat-card">
              <div className="stat-head"><span>Total headcount</span><span className="stat-icon stat-violet"><Users size={17} /></span></div>
              <div className="stat-number">{metrics?.headcount ?? 247} <span className="stat-change"><ArrowDownRight size={13} /> 4.2%</span></div>
              <div className="stat-foot"><span>vs. last month</span><span className="sparkline spark-violet"><i /><i /><i /><i /><i /><i /><i /><i /></span></div>
            </article>
            <article className="stat-card">
              <div className="stat-head"><span>Active departments</span><span className="stat-icon stat-blue"><Building2 size={17} /></span></div>
              <div className="stat-number">{metrics?.activeUnits ?? 12} <span className="stat-change positive"><ArrowDownRight size={13} /> 2 new</span></div>
              <div className="stat-foot"><span>across 3 business units</span><span className="sparkline spark-blue"><i /><i /><i /><i /><i /><i /><i /><i /></span></div>
            </article>
            <article className="stat-card">
              <div className="stat-head"><span>Open positions</span><span className="stat-icon stat-orange"><BriefcaseBusiness size={17} /></span></div>
              <div className="stat-number">{metrics?.vacancies ?? 18} <span className="stat-change attention"><ArrowDown size={13} /> 3.1%</span></div>
              <div className="stat-foot"><span>7.3% of total headcount</span><span className="sparkline spark-orange"><i /><i /><i /><i /><i /><i /><i /><i /></span></div>
            </article>
            <article className="stat-card">
              <div className="stat-head"><span>Pending approvals</span><span className="stat-icon stat-green"><Clock3 size={17} /></span></div>
              <div className="stat-number">{metrics?.pendingRequests ?? 7} <span className="stat-change attention">Needs attention</span></div>
              <div className="stat-foot"><span>3 awaiting your review</span><span className="sparkline spark-green"><i /><i /><i /><i /><i /><i /><i /><i /></span></div>
            </article>
          </section>}

          {activeNav === 'Overview' && <section className="content-grid">
            <article className="panel chart-panel">
              <div className="panel-heading">
                <div><div className="panel-title">Organisation structure</div><div className="panel-subtitle">A live view of your reporting structure</div></div>
                <div className="panel-actions"><button className="button button-quiet" onClick={() => setShowRequest(true)}><Plus size={15} /> Add position</button><button className="button button-outline" onClick={() => setActiveNav('Org chart')}>View full chart <ArrowRight size={14} /></button><button className="icon-button panel-more" aria-label="More chart options"><Ellipsis size={18} /></button></div>
              </div>
              <div className="chart-toolbar">
                <label className="chart-search"><Search size={15} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a person or position..." /></label>
                <div className="chart-tools"><button className="chart-tool" onClick={() => setQuery('')}><SlidersHorizontal size={15} /> Filter <ChevronDown size={13} /></button><span className="view-divider" /><button className="zoom-button" aria-label="Zoom out">−</button><span className="zoom-label">100%</span><button className="zoom-button" aria-label="Zoom in">+</button><button className="zoom-button fit-button" onClick={() => setExpanded(!expanded)} aria-label="Toggle chart layout"><Sparkles size={14} /></button></div>
              </div>
              <div className={`org-chart${expanded ? '' : ' chart-compact'}`}>
                {chart.map((node) => <OrgNode key={node.id} node={node} query={query} onSelect={setSelectedNode} selectedId={selectedNode?.id} />)}
              </div>
              <div className="chart-footer"><span><span className={apiStatus === 'connected' ? 'live-dot' : 'demo-dot'} /> {apiStatus === 'connected' ? 'Connected to MySQL' : 'Demo data · not connected'} <span className="chart-footer-divider">·</span> Last updated 9:41 AM</span><button onClick={() => setActiveNav('Org chart')}>Open chart workspace <ArrowRight size={14} /></button></div>
            </article>

            <div className="right-column">
              <article className="panel activity-panel">
                <div className="panel-heading compact-heading"><div><div className="panel-title">Recent activity</div><div className="panel-subtitle">The latest changes in your organisation</div></div><button className="icon-button panel-more" aria-label="More activity options"><Ellipsis size={18} /></button></div>
                <div className="activity-list">
                  {activities.map(({ initials, color, title, detail, time, icon: Icon }) => (
                    <div className="activity-item" key={title}><div className="activity-avatar"><Avatar initials={initials} color={color} small /></div><div className="activity-copy"><strong>{title}</strong><span>{detail}</span><small>{time}</small></div><span className={`activity-type type-${color}`}><Icon size={13} /></span></div>
                  ))}
                </div>
                <button className="activity-link" onClick={() => setActiveNav('Change requests')}>View all activity <ArrowRight size={14} /></button>
              </article>
              <article className="approval-card">
                <div className="approval-top"><span className="approval-icon"><ShieldCheck size={18} /></span><span className="approval-tag">ACTION REQUIRED</span></div>
                <div className="approval-title">3 requests need your review</div>
                <p>Structural changes are waiting for your approval.</p>
                <div className="approval-bottom"><div className="approval-avatars"><Avatar initials="AO" color="orange" small /><Avatar initials="DM" color="blue" small /><Avatar initials="NE" color="pink" small /><span>+2</span></div><button onClick={() => setActiveNav('Change requests')}>Review requests <ArrowRight size={14} /></button></div>
              </article>
            </div>
          </section>}

          {activeNav === 'Overview' && <section className="bottom-grid">
            <article className="panel vacancy-panel">
              <div className="panel-heading compact-heading"><div><div className="panel-title">Open positions</div><div className="panel-subtitle">Roles waiting to be filled</div></div><button className="text-link" onClick={() => setActiveNav('Positions')}>View all <ArrowRight size={14} /></button></div>
              <div className="vacancy-table">
                <div className="table-head"><span>POSITION</span><span>DEPARTMENT</span><span>OPENED</span><span /></div>
                <div className="table-row"><span className="role-cell"><span className="role-square"><BriefcaseBusiness size={14} /></span><strong>Head of Procurement</strong></span><span>Procurement</span><span>Oct 14, 2024</span><span className="priority priority-high">High priority</span></div>
                <div className="table-row"><span className="role-cell"><span className="role-square"><BriefcaseBusiness size={14} /></span><strong>Product Designer</strong></span><span>Product &amp; Design</span><span>Oct 10, 2024</span><span className="priority priority-normal">In progress</span></div>
              </div>
            </article>
            <article className="panel insight-panel"><div className="insight-top"><span className="insight-icon"><Sparkles size={16} /></span><span>ORG INSIGHT</span><button className="icon-button panel-more" aria-label="More insights"><Ellipsis size={18} /></button></div><p>Your <strong>Operations team</strong> has the widest span of control with <strong>8 direct reports</strong>.</p><div className="insight-bottom"><span>Consider reviewing team structure</span><button onClick={() => setActiveNav('Analytics')}>Explore <ArrowRight size={13} /></button></div></article>
          </section>}
          {activeNav === 'Org chart' && <section className="panel chart-panel chart-workspace">
            <div className="panel-heading">
              <div><div className="panel-title">Reporting structure</div><div className="panel-subtitle">{positionCount} positions · {departments.length} departments</div></div>
              <div className="panel-actions"><button className="button button-quiet" onClick={() => setShowRequest(true)}><Plus size={15} /> Add position</button><button className="button button-outline" onClick={() => setExpanded(!expanded)}><Sparkles size={14} /> {expanded ? 'Compact view' : 'Expand view'}</button></div>
            </div>
            <div className="chart-toolbar">
              <label className="chart-search"><Search size={15} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a person or position..." /></label>
              <div className="chart-tools"><button className="chart-tool" onClick={() => setQuery('')}><SlidersHorizontal size={15} /> Clear search</button><span className="view-divider" /><span className="chart-status"><span className={apiStatus === 'connected' ? 'live-dot' : 'demo-dot'} /> {apiStatus === 'connected' ? 'MySQL connected' : 'Demo data'}</span></div>
            </div>
            <div className={`org-chart chart-workspace-canvas${expanded ? '' : ' chart-compact'}`}>
              {chart.map((node) => <OrgNode key={node.id} node={node} query={query} onSelect={setSelectedNode} selectedId={selectedNode?.id} />)}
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
            <div className="panel-heading"><div><div className="panel-title">Approval queue</div><div className="panel-subtitle">Sample requests · approval workflow is not yet configured</div></div><span className="nav-badge">3 awaiting review</span></div>
            <div className="request-list">{[
              ['Transfer request · Michael Chen', 'Finance · Requested by Michael Chen', 'Needs review', 'Oct 21'],
              ['New position · Business Development Manager', 'Sales · Requested by Amara Okafor', 'Pending', 'Oct 20'],
              ['Reporting line update · Regional Operations', 'Operations · Requested by David Mensah', 'Pending', 'Oct 19'],
            ].map(([title, detail, status, date]) => <article className="request-row" key={title}><span className="request-icon"><FileText size={17} /></span><span className="directory-main"><strong>{title}</strong><small>{detail}</small></span><span className="request-status">{status}</span><time>{date}</time><button className="button button-outline" onClick={() => setRequestNotice({ message: 'Approval routing is not configured in this MVP.', success: false })}>Review</button></article>)}</div>
          </section>}
          {activeNav === 'Analytics' && <section className="analytics-grid">
            <article className="panel analytics-card"><span className="analytics-icon stat-violet"><Users size={17} /></span><span>Total headcount</span><strong>{metrics?.headcount ?? 247}</strong><small>Assigned employees</small></article>
            <article className="panel analytics-card"><span className="analytics-icon stat-orange"><BriefcaseBusiness size={17} /></span><span>Open positions</span><strong>{metrics?.vacancies ?? 18}</strong><small>Unfilled positions</small></article>
            <article className="panel analytics-card"><span className="analytics-icon stat-blue"><Building2 size={17} /></span><span>Departments</span><strong>{metrics?.activeUnits ?? departments.length}</strong><small>Active organisational units</small></article>
            <article className="panel analytics-card"><span className="analytics-icon stat-green"><GitBranch size={17} /></span><span>Reporting depth</span><strong>{Math.max(0, ...allPositions.map((position) => position.manager === '—' ? 1 : 2))} levels</strong><small>From the current chart view</small></article>
          </section>}
          {activeNav === 'Settings' && <section className="panel settings-page"><div className="panel-heading"><div><div className="panel-title">Organisation profile</div><div className="panel-subtitle">Basic workspace details</div></div></div><div className="settings-fields"><label>Organisation name<input value="Pyrich Group" readOnly /></label><label>Workspace slug<input value="pyrich-group" readOnly /></label><label>Data connection<input value={apiStatus === 'connected' ? 'MySQL connected' : 'Demo mode · database not connected'} readOnly /></label></div><div className="settings-note"><ShieldCheck size={16} /> Authentication, role permissions, and tenant controls are not configured in this prototype.</div></section>}
          <footer className="page-footer"><span>© 2024 Organize. All rights reserved.</span><span><span className="live-dot" /> All systems operational</span></footer>
        </div>
      </main>

      {selectedNode && <aside className="detail-drawer"><button className="drawer-close" onClick={() => setSelectedNode(null)} aria-label="Close position details"><X size={18} /></button><div className="drawer-eyebrow">POSITION DETAILS</div><Avatar initials={selectedNode.initials} color={selectedNode.color} /><h2>{selectedNode.role}</h2><p>{selectedNode.name}</p><div className="drawer-field"><span>Department</span><strong>{selectedNode.unit}</strong></div><div className="drawer-field"><span>Status</span><strong>{selectedNode.vacant ? 'Vacant' : 'Filled'}</strong></div><button className="button button-outline drawer-button" onClick={() => setSelectedNode(null)}>View position</button></aside>}

      {showRequest && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowRequest(false) }}><form className="request-modal" onSubmit={addPosition}><div className="modal-heading"><div><span className="modal-eyebrow">STRUCTURE CHANGE</span><h2>Create a position</h2><p>Add a role to your organisation structure.</p></div><button type="button" className="icon-button" onClick={() => setShowRequest(false)} aria-label="Close"><X size={18} /></button></div><label className="form-label">Position title<input name="title" placeholder="e.g. Business Development Manager" required /></label><label className="form-label">Department<input name="unit" placeholder="e.g. Sales" required /></label><label className="form-label">Reporting to<select name="manager"><option>Chief Operating Officer</option><option>Chief Executive Officer</option><option>Chief Financial Officer</option></select></label><div className="modal-note"><ShieldCheck size={16} /> This will be added as a vacant position, pending approval.</div><div className="modal-actions"><button type="button" className="button button-outline" onClick={() => setShowRequest(false)}>Cancel</button><button className="button button-primary" type="submit"><Plus size={15} /> Create position</button></div></form></div>}
      {requestNotice && <div className={`toast${requestNotice.success ? '' : ' toast-error'}`}><span>{requestNotice.success ? <Check size={15} /> : <CircleHelp size={15} />}</span> {requestNotice.message}</div>}
    </div>
  )
}

export default App
