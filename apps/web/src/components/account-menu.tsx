import { useSession, useSwitchUser } from '@tallyboard/core/react';
import { UserRoundIcon } from 'lucide-react';
import { useToast } from '@/components/toaster';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { setTheme, type Theme, useTheme } from '@/lib/theme';

export default function AccountMenu() {
  const { data: session } = useSession();
  const switchUser = useSwitchUser();
  const theme = useTheme();
  const toast = useToast();
  if (!session) return null;
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="lg" aria-label={`Account: ${session.user.name}, ${session.user.role}`}>
          <UserRoundIcon />
          <span className="hidden sm:inline">{session.user.name}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel>Demo account</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={session.user.id}
          onValueChange={(id) =>
            switchUser.mutate(id, {
              onSuccess: ({ user }) => toast({ message: `You are now ${user.name}, ${user.role.toLowerCase()}.` }),
              onError: (error) => toast({ message: `The account was not changed. ${error.message}` }),
            })
          }
        >
          {session.users.map((user) => (
            <DropdownMenuRadioItem key={user.id} value={user.id}>
              <span>
                {user.name}
                <span className="block text-xs text-muted-foreground">{user.role}</span>
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Theme</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={theme} onValueChange={(value) => setTheme(value as Theme)}>
          <DropdownMenuRadioItem value="system">Same as the device</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="light">Light</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark">Dark</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
