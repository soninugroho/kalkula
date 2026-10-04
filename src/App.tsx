import { useEffect } from 'react';
import { useActiveProfile, useAppStore } from './store/useAppStore';
import { SetupScreen } from './ui/screens/SetupScreen';
import { ProfilesScreen } from './ui/screens/ProfilesScreen';
import { HomeScreen } from './ui/screens/HomeScreen';
import { DiagnosticIntro } from './ui/screens/DiagnosticIntro';
import { PlayScreen } from './ui/screens/PlayScreen';
import { ResultsScreen } from './ui/screens/ResultsScreen';
import { DiagnosticResults } from './ui/screens/DiagnosticResults';
import { ParentDashboard } from './ui/screens/ParentDashboard';
import { ParentGate } from './ui/screens/ParentGate';

export default function App() {
  const { loaded, screen, init, go, hasParentPin, parentUnlocked } = useAppStore();
  const profile = useActiveProfile();

  useEffect(() => {
    void init();
  }, [init]);

  if (!loaded) return null;

  const needsProfile = ['home', 'diagnosticIntro', 'play', 'results', 'diagnosticResults'].includes(screen.name);
  const view = needsProfile && !profile ? <ProfilesScreen /> : (() => {
    switch (screen.name) {
      case 'setup': return <SetupScreen />;
      case 'home': return <HomeScreen />;
      case 'diagnosticIntro': return <DiagnosticIntro />;
      case 'play': return <PlayScreen />;
      case 'results': return <ResultsScreen />;
      case 'diagnosticResults': return <DiagnosticResults />;
      case 'parent':
        return parentUnlocked ? <ParentDashboard /> : <ParentGate mode={hasParentPin ? 'unlock' : 'create'} onCancel={() => go({ name: 'profiles' })} />;
      default: return <ProfilesScreen />;
    }
  })();

  return (
    <div data-reduced-motion={profile?.settings.reducedMotion ? 'true' : 'false'} className="min-h-full">
      {view}
    </div>
  );
}
