import React from 'react'
import { View, Text, TouchableOpacity, ActivityIndicator, StyleSheet } from 'react-native'
import { useColors } from '@/hooks/useColors'
import { spacing, fontSize, radius } from '@/theme/spacing'

interface Props {
  hasMore: boolean
  isFetching: boolean
  onLoadMore: () => void
}

export function LoadMoreFooter({ hasMore, isFetching, onLoadMore }: Props) {
  const colors = useColors()

  if (!hasMore && !isFetching) return null

  return (
    <View style={styles.container}>
      {isFetching ? (
        <ActivityIndicator size="small" color={colors.primary} />
      ) : (
        <TouchableOpacity
          style={[styles.btn, { backgroundColor: colors.surface, borderColor: colors.border }]}
          onPress={onLoadMore}
          activeOpacity={0.7}
        >
          <Text style={[styles.btnText, { color: colors.primary }]}>Load more</Text>
        </TouchableOpacity>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  container: { alignItems: 'center', paddingVertical: spacing.lg },
  btn: {
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.sm + 2,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  btnText: { fontSize: fontSize.sm, fontWeight: '600' },
})
