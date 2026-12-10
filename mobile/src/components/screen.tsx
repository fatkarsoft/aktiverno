import type { ReactNode } from 'react';
import { View } from 'react-native';
import { SafeAreaView as SafeAreaViewBase } from 'react-native-safe-area-context';
import { withUniwind } from 'uniwind';

/** Third-party views need Uniwind's wrapper to read `className` (only React Native's own components are styled). */
const SafeAreaView = withUniwind(SafeAreaViewBase);

/** Page frame: theme background, safe areas, 16 px side padding (web: `px-4` on phones). */
export function Screen({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <SafeAreaView className="flex-1 bg-background" edges={['top', 'left', 'right']}>
      <View className={`flex-1 px-4 ${className}`}>{children}</View>
    </SafeAreaView>
  );
}
