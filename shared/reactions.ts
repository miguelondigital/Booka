/** The emoji members can react with, in display order. Anything else is rejected. */
export const REACTIONS = ['👍', '❤️', '😂', '😮', '😢'] as const

export type ReactionEmoji = (typeof REACTIONS)[number]

export function isReaction(value: unknown): value is ReactionEmoji {
  return REACTIONS.includes(value as ReactionEmoji)
}
