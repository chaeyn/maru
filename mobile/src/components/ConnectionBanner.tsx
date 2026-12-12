import { useT } from '../i18n';
import { CloudOff, RefreshCw, ShieldX } from 'lucide-react-native';
import { Pressable, StyleSheet } from 'react-native';
import { reconnect, useMaru } from '../lib/store';
import { Text } from './Text';
import { radius, useTheme } from './theme';

export function ConnectionBanner() {
  const t = useTheme();
  const { t: tr } = useT();
  const connection = useMaru((s) => s.connection);
  if (!connection || connection.kind === 'connected') return null;
  const refused = connection.kind === 'refused';
  const Icon = refused ? ShieldX : connection.kind === 'offline' ? CloudOff : RefreshCw;
  let text = tr('banner.connecting');
  if (connection.kind === 'offline') text = tr('banner.offline', { seconds: Math.round(connection.retryInMs / 1000) });
  if (refused) text = tr('banner.refused', { message: connection.message });
  return (
    <Pressable onPress={reconnect} style={[styles.banner, { backgroundColor: refused ? t.danger : t.elevated }]}>
      <Icon size={15} color={refused ? '#fff' : t.textSecondary} />
      <Text variant="footnote" tone="secondary" style={[{ flex: 1 }, refused && { color: '#fff' }]} numberOfLines={2}>
        {text}
      </Text>
      {!refused && (
        <Text variant="footnote" weight="semibold">
          {tr('banner.connectNow')}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  banner: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 16, marginVertical: 6, paddingHorizontal: 14, paddingVertical: 10, borderRadius: radius.lg },
});
