import { router } from 'expo-router';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  Body,
  EmptyState,
  ErrorState,
  Heading,
  LoadingState,
  PrimaryButton,
  Screen,
  colors,
  spacing,
} from '../../src/design-system/index.js';
import { jobRowLabel } from '../../src/features/jobs/a11y.js';
import { describeError } from '../../src/features/jobs/errors.js';
import { formatSchedule, statusLabel } from '../../src/features/jobs/format.js';
import { useJobList } from '../../src/features/jobs/use-jobs.js';

export default function CustomerJobsScreen(): React.JSX.Element {
  const { items, status, error, hasMore, loadingMore, refresh, loadMore } = useJobList();

  if (status === 'loading') {
    return (
      <Screen>
        <LoadingState label="Loading your jobs" />
      </Screen>
    );
  }

  if (status === 'error') {
    const described = describeError(error);
    return (
      <Screen>
        <ErrorState title={described.title} message={described.message} onRetry={refresh} />
      </Screen>
    );
  }

  return (
    <Screen>
      <Heading>Your jobs</Heading>
      <PrimaryButton
        label="Post a job"
        onPress={() => router.push('/(customer)/jobs/new/service')}
      />
      {items.length === 0 ? (
        <EmptyState
          title="No jobs yet"
          message="Post your first job and choose a service to get started."
        />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(job) => job.id}
          renderItem={({ item }) => (
            <Pressable
              accessibilityLabel={jobRowLabel(item)}
              accessibilityRole="button"
              onPress={() =>
                router.push({ pathname: '/(customer)/jobs/[id]', params: { id: item.id } })
              }
              style={styles.row}
            >
              <View style={styles.rowHeader}>
                <Text style={styles.rowTitle} numberOfLines={2}>
                  {item.title}
                </Text>
                <Text style={styles.badge}>{statusLabel(item.status)}</Text>
              </View>
              <Body>{formatSchedule(item.schedule)}</Body>
              <Body>{item.location.city ?? 'Location shared after booking'}</Body>
            </Pressable>
          )}
          ItemSeparatorComponent={() => <View style={styles.separator} />}
          ListFooterComponent={
            hasMore ? (
              <PrimaryButton
                label={loadingMore ? 'Loading more jobs' : 'Load more'}
                onPress={loadMore}
                disabled={loadingMore}
              />
            ) : null
          }
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: {
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    padding: spacing.md,
    gap: spacing.xs,
  },
  rowHeader: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  rowTitle: { flex: 1, fontSize: 17, fontWeight: '600', color: colors.text },
  badge: { fontSize: 13, color: colors.primary, fontWeight: '600' },
  separator: { height: spacing.sm },
});
