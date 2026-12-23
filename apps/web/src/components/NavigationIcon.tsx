import {
  Activity,
  Braces,
  ClipboardList,
  FlaskConical,
  FolderOpen,
  GitBranch,
  Globe,
  Handshake,
  KeyRound,
  Layers,
  LayoutGrid,
  ListChecks,
  Lock,
  Monitor,
  Network,
  Package,
  Play,
  Route,
  ScanSearch,
  Settings,
  ShieldCheck,
  Sparkles,
  Timer,
  TrendingUp,
  Webhook,
  Wrench,
} from '@lupin/ui';

/**
 * One icon per page, keyed by the manifest's page id. Every page in the menu has its own, so
 * no two rows of one list share an icon; `Layers` is only for a page added without one.
 */
export const NAVIGATION_ICONS = {
  runs: ListChecks,
  runner: Play,
  insights: FlaskConical,
  analytics: TrendingUp,
  quarantine: ShieldCheck,
  toolbox: Wrench,
  portfolio: LayoutGrid,
  dashboard: Activity,
  delivery: Route,
  'ai-code': Braces,
  agents: Sparkles,
  health: ScanSearch,
  'supply-chain': Package,
  prs: GitBranch,
  issues: ClipboardList,
  repos: FolderOpen,
  'settings-appearance': Monitor,
  'settings-projects': FolderOpen,
  'settings-reports': ClipboardList,
  'settings-quality-gates': ShieldCheck,
  'settings-members': Handshake,
  'settings-ai': Sparkles,
  'settings-integrations': Webhook,
  'settings-identity': KeyRound,
  'settings-marketplace': Package,
  'settings-sessions': Timer,
  'settings-access': Lock,
  'settings-audit': ListChecks,
  'settings-deployment': Globe,
  map: Network,
  settings: Settings,
};

export function NavigationIcon({
  id,
  className = 'me-2 shrink-0 text-fg-muted',
}: {
  id: string;
  className?: string;
}) {
  const Icon = NAVIGATION_ICONS[id as keyof typeof NAVIGATION_ICONS] ?? Layers;
  return <Icon size={15} aria-hidden="true" className={className} />;
}
