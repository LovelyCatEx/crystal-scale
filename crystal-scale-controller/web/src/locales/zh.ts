export const zh = {
  app: {
    title: 'crystal-scale',
  },
  common: {
    logout: '退出登录',
    back: '返回',
  },
  init: {
    title: '初始化',
    description: '创建第一个管理员账号。',
    username: '用户名',
    password: '密码',
    confirm: '确认密码',
    submit: '创建账号',
    mismatch: '两次输入的密码不一致。',
    failed: '初始化失败。',
  },
  login: {
    title: '登录',
    username: '用户名',
    password: '密码',
    submit: '登录',
    invalid: '用户名或密码错误。',
  },
  networks: {
    title: '网络',
    namePlaceholder: '网络名称',
    create: '创建',
    empty: '还没有网络。',
    createFailed: '网络创建失败。',
    columns: {
      name: '名称',
      cidr: '网段',
      port: '端口',
      members: '成员',
      invite: '邀请码',
    },
  },
  network: {
    members: '成员',
    noMembers: '还没有设备加入。',
    resetInvite: '重置',
    remove: '移除',
    delete: '删除网络',
    deleteConfirm: '确定删除这个网络?其中的设备会断开。',
    columns: {
      ip: '地址',
      device: '设备',
      platform: '平台',
    },
  },
};
