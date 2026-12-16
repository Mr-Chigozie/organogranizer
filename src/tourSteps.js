// Each step opens `page`, then points at the first visible element matching `target`.
// Steps without a target (or whose target is missing) are shown in the centre of the screen.
export function getTourSteps({ canEdit, isAdmin }) {
  return [
    {
      page: 'Overview',
      title: 'Welcome to your workspace',
      body: 'This one-minute tour shows you where things are. You can skip it now and replay it later from Help.',
    },
    {
      page: 'Overview',
      target: '.primary-nav',
      side: 'right',
      title: 'Find your way around',
      body: 'Use this menu to open the org chart or browse departments, positions and people as lists.',
    },
    {
      page: 'Overview',
      target: '.stat-grid',
      title: 'Your organisation at a glance',
      body: 'See headcount, active departments, open positions and pending requests.',
    },
    {
      page: 'Org chart',
      target: '.chart-workspace-canvas',
      title: 'See who reports to whom',
      body: 'Each card is a position, with its reports below it. A green dot means filled and an orange dot means vacant. Click a card for details.',
    },
    canEdit && {
      page: 'Org chart',
      target: '.org-children .person-card',
      side: 'right',
      title: 'Drag a card to change its manager',
      body: 'Drop a card onto its new manager. Everyone below it moves too, and the change saves straight away. On a phone or tablet, tap the card and use “Move under”.',
    },
    {
      page: 'Org chart',
      target: '.chart-workspace .chart-search',
      title: 'Find someone quickly',
      body: 'Type a name, position or department to narrow the chart to matching cards and their managers.',
    },
    canEdit && {
      page: 'Org chart',
      target: '.welcome-actions .button-primary',
      title: 'Add a position',
      body: 'Give the new role a title, a department and a manager. It appears on the chart as vacant.',
    },
    {
      page: 'Change requests',
      target: canEdit ? '.welcome-actions .button-outline' : '.data-page',
      title: canEdit ? 'Record a change request' : 'Follow change requests',
      body: canEdit
        ? 'Note a change you want to make, why, and when it should take effect. Everyone in the workspace can see it.'
        : 'See the structural changes your colleagues have proposed, and the status of each one.',
    },
    isAdmin && {
      page: 'Settings',
      target: '.invite-form',
      title: 'Invite your team',
      body: 'Create an invite, then send the link yourself, as no email goes out. Viewers can look, editors can change the chart, and admins can also invite people.',
    },
    {
      page: 'Overview',
      target: '.topbar-help',
      title: 'You’re all set',
      body: 'Click Help whenever you want to see this tour again.',
    },
  ].filter(Boolean)
}
