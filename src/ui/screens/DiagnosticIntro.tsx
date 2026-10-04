import { useActiveProfile, useAppStore } from '../../store/useAppStore';
import { Avatar, Button, Card, TopBar } from '../components/ui';

export function DiagnosticIntro() {
  const profile = useActiveProfile()!;
  const { startDiagnostic, go } = useAppStore();
  return (
    <div className="mx-auto max-w-xl px-4 py-8">
      <TopBar onBack={() => go({ name: 'profiles' })} />
      <Card className="anim-pop text-center">
        <div className="mx-auto mb-4 w-fit"><Avatar name={profile.name} color={profile.color} size={72} /></div>
        <h1 className="text-2xl font-extrabold sm:text-3xl">Hi {profile.name}! Ready for a warm-up quest?</h1>
        <p className="mx-auto mt-3 max-w-md text-ink-soft">
          A mix of quick puzzles so Kalkula can learn what you already know. It's not a test — some will be easy, some tricky.
 If you're not sure, give your best guess.
        </p>
        <ul className="mx-auto mt-5 max-w-xs space-y-2 text-left text-sm">
          <li>⏱️ About 3–5 minutes</li>
          <li>🧩 Questions adapt as you go</li>
          <li>🗺️ At the end you'll see your starting map</li>
        </ul>
        <Button onClick={startDiagnostic} className="mt-6 w-full py-4 text-lg">Start the quest</Button>
      </Card>
    </div>
  );
}
