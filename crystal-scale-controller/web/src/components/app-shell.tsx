import { Layers, LogOut, Network, Users } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';

import {
  AnimatedSidebar,
  AnimatedSidebarContent,
  AnimatedSidebarFooter,
  AnimatedSidebarGroup,
  AnimatedSidebarGroupContent,
  AnimatedSidebarGroupLabel,
  AnimatedSidebarHeader,
  AnimatedSidebarInset,
  AnimatedSidebarMenu,
  AnimatedSidebarMenuButton,
  AnimatedSidebarMenuItem,
  AnimatedSidebarProvider,
  AnimatedSidebarTrigger,
} from '@/components/motion/animated-sidebar';

type ShellProps = {
  username: string;
  onLogout: () => void;
};

/** 顶部一行 + 左侧菜单 + 右侧内容的骨架,登录后的所有页面共用。 */
export function AppShell({ username, onLogout }: ShellProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { pathname } = useLocation();

  return (
    <AnimatedSidebarProvider>
      <AnimatedSidebar>
        <AnimatedSidebarHeader className="px-4 py-3">
          <span className="truncate font-semibold">{t('app.title')}</span>
        </AnimatedSidebarHeader>

        <AnimatedSidebarContent>
          <AnimatedSidebarGroup>
            <AnimatedSidebarGroupLabel>{t('nav.manage')}</AnimatedSidebarGroupLabel>
            <AnimatedSidebarGroupContent>
              <AnimatedSidebarMenu>
                <AnimatedSidebarMenuItem>
                  <AnimatedSidebarMenuButton
                    icon={<Layers className="size-4" />}
                    isActive={pathname === '/' || pathname.startsWith('/networks')}
                    onSelect={() => navigate('/')}
                  >
                    {t('nav.allNetworks')}
                  </AnimatedSidebarMenuButton>
                </AnimatedSidebarMenuItem>
                <AnimatedSidebarMenuItem>
                  <AnimatedSidebarMenuButton
                    icon={<Users className="size-4" />}
                    isActive={pathname === '/users'}
                    onSelect={() => navigate('/users')}
                  >
                    {t('nav.users')}
                  </AnimatedSidebarMenuButton>
                </AnimatedSidebarMenuItem>
              </AnimatedSidebarMenu>
            </AnimatedSidebarGroupContent>
          </AnimatedSidebarGroup>

          <AnimatedSidebarGroup>
            <AnimatedSidebarGroupContent>
              <AnimatedSidebarMenu>
                <AnimatedSidebarMenuItem>
                  <AnimatedSidebarMenuButton
                    icon={<Network className="size-4" />}
                    isActive={pathname === '/joined'}
                    onSelect={() => navigate('/joined')}
                  >
                    {t('nav.networks')}
                  </AnimatedSidebarMenuButton>
                </AnimatedSidebarMenuItem>
              </AnimatedSidebarMenu>
            </AnimatedSidebarGroupContent>
          </AnimatedSidebarGroup>
        </AnimatedSidebarContent>

        <AnimatedSidebarFooter className="px-2 py-3">
          <AnimatedSidebarMenu>
            <AnimatedSidebarMenuItem>
              <AnimatedSidebarMenuButton icon={<LogOut className="size-4" />} onSelect={onLogout}>
                {t('common.logout')}
              </AnimatedSidebarMenuButton>
            </AnimatedSidebarMenuItem>
          </AnimatedSidebarMenu>
        </AnimatedSidebarFooter>
      </AnimatedSidebar>

      <AnimatedSidebarInset className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b px-4 py-3">
          <AnimatedSidebarTrigger />
          <span className="ml-auto text-sm text-muted-foreground">{username}</span>
        </header>
        <div className="min-w-0 flex-1 p-6">
          <Outlet />
        </div>
      </AnimatedSidebarInset>
    </AnimatedSidebarProvider>
  );
}
