export const en = {
  app: {
    title: 'crystal-scale',
  },
  common: {
    logout: 'Sign out',
    back: 'Back',
  },
  init: {
    title: 'Set up',
    description: 'Create the first administrator account.',
    username: 'Username',
    password: 'Password',
    confirm: 'Confirm password',
    submit: 'Create account',
    mismatch: 'Passwords do not match.',
    failed: 'Setup failed.',
  },
  login: {
    title: 'Sign in',
    username: 'Username',
    password: 'Password',
    submit: 'Sign in',
    invalid: 'Incorrect username or password.',
  },
  networks: {
    title: 'Networks',
    namePlaceholder: 'Network name',
    create: 'Create',
    empty: 'No networks yet.',
    createFailed: 'Could not create the network.',
    columns: {
      name: 'Name',
      cidr: 'Subnet',
      port: 'Port',
      members: 'Members',
      invite: 'Invite code',
    },
  },
  network: {
    members: 'Members',
    noMembers: 'No devices have joined yet.',
    resetInvite: 'Reset',
    remove: 'Remove',
    delete: 'Delete network',
    deleteConfirm: 'Delete this network? Devices in it will be disconnected.',
    columns: {
      ip: 'Address',
      device: 'Device',
      platform: 'Platform',
    },
  },
};
