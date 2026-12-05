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
} from '../../../../src/design-system/index.js';
import {
  formatDuration,
  formatMoney,
  hasMore,
  serviceSubtitle,
  sortCategories,
} from '../../../../src/features/catalog/catalog-view.js';
import { useCatalog } from '../../../../src/features/catalog/use-catalog.js';
import { describeError } from '../../../../src/features/jobs/errors.js';
import { useJobDraft } from '../../../../src/features/jobs/draft-context.js';
import { LabeledInput } from '../../../../src/features/jobs/ui.js';

export default function ChooseServiceScreen(): React.JSX.Element {
  const { draft, update } = useJobDraft();
  const catalog = useCatalog();
  const categories = sortCategories(catalog.categories);

  return (
    <Screen>
      <Heading>What do you need done?</Heading>
      <LabeledInput
        label="Search services"
        value={catalog.search}
        onChangeText={catalog.searchFor}
        placeholder="e.g. leak repair"
        autoCapitalize="none"
      />
      <View style={styles.chips}>
        <Pressable
          accessibilityLabel="All services"
          accessibilityRole="radio"
          accessibilityState={{ selected: catalog.categoryId === null }}
          onPress={() => catalog.selectCategory(null)}
          style={[styles.chip, catalog.categoryId === null && styles.chipSelected]}
        >
          <Text style={styles.chipLabel}>All</Text>
        </Pressable>
        {categories.map((category) => (
          <Pressable
            key={category.id}
            accessibilityLabel={category.name}
            accessibilityRole="radio"
            accessibilityState={{ selected: catalog.categoryId === category.id }}
            onPress={() => catalog.selectCategory(category.id)}
            style={[styles.chip, catalog.categoryId === category.id && styles.chipSelected]}
          >
            <Text style={styles.chipLabel}>{category.name}</Text>
          </Pressable>
        ))}
      </View>

      {catalog.status === 'loading' ? <LoadingState label="Loading services" /> : null}
      {catalog.status === 'error' ? (
        <ErrorState
          title={describeError(catalog.error).title}
          message={describeError(catalog.error).message}
          onRetry={catalog.reload}
        />
      ) : null}
      {catalog.status === 'ready' && catalog.services.length === 0 ? (
        <EmptyState
          title="No services match"
          message="Try another category or search term."
        />
      ) : null}

      <FlatList
        data={catalog.services}
        keyExtractor={(service) => service.id}
        renderItem={({ item }) => {
          const selected = draft.serviceId === item.id;
          return (
            <Pressable
              accessibilityLabel={`${item.name}. ${serviceSubtitle(item, categories)}`}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              onPress={() =>
                update({
                  serviceId: item.id,
                  serviceName: item.name,
                  requirementSchemaVersion: item.requirementSchemaVersion,
                })
              }
              style={[styles.service, selected && styles.serviceSelected]}
            >
              <Text style={styles.serviceName}>{item.name}</Text>
              <Body>{serviceSubtitle(item, categories)}</Body>
              <Body>{formatDuration(item.durationMinutes)} · {formatMoney(item.basePrice)}</Body>
            </Pressable>
          );
        }}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        ListFooterComponent={
          hasMore({ nextCursor: catalog.nextCursor }) ? (
            <PrimaryButton label="Load more services" onPress={catalog.loadMore} />
          ) : null
        }
      />

      <PrimaryButton
        label="Continue with this service"
        disabled={draft.serviceId === null}
        onPress={() => router.push('/(customer)/jobs/new/details')}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  chipSelected: { borderColor: colors.primary, backgroundColor: colors.surface },
  chipLabel: { color: colors.muted, fontSize: 14 },
  service: {
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    padding: spacing.md,
    gap: spacing.xs,
  },
  serviceSelected: { borderColor: colors.primary, backgroundColor: colors.surface },
  serviceName: { fontSize: 17, fontWeight: '600', color: colors.text },
  separator: { height: spacing.sm },
});
