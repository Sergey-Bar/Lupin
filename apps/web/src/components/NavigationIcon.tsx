import {
  Activity,
  Braces,
  Bug,
  FlaskConical,
  Globe,
  KeyRound,
  Layers,
  ListChecks,
  Monitor,
  Play,
  Settings,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from '@lupin/ui';

const icons = {
  access: KeyRound,
  members: KeyRound,
  audit: ListChecks,
  deployment: Globe,
  reports: ListChecks,
  runs: ListChecks,
  runner: Play,
  insights: FlaskConical,
  analytics: TrendingUp,
  quarantine: ShieldCheck,
  flaky: Bug,
  health: ShieldCheck,
  'repo-health': Activity,
  'ai-code': Braces,
  agents: Sparkles,
  appearance: Monitor,
  settings: Settings,
};

export function NavigationIcon({ id }: { id: string }) {
  const Icon = icons[id as keyof typeof icons] ?? Layers;
  return <Icon size={15} aria-hidden="true" className="me-2 shrink-0 text-fg-muted" />;
}
