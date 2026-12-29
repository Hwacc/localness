import { z } from 'zod/v4'

const id = z.number().int().positive()

/** Start a review of the outdated cells of some keys. */
export const zAiReviewCreate = z.object({
  keyIds: z.array(id).min(1).max(1000),
  locales: z.array(z.string().min(1)).max(50).optional(),
  /** Ignore stored verdicts and ask the model again. */
  refresh: z.boolean().default(false),
})
export type ZAiReviewCreate = z.infer<typeof zAiReviewCreate>

/** Accept the `still-valid` verdicts the reviewer picked. */
export const zAiReviewAccept = z.object({
  items: z
    .array(z.object({ id: z.string().min(1) }))
    .min(1)
    .max(200),
})
export type ZAiReviewAccept = z.infer<typeof zAiReviewAccept>

/** Publish revised translations from the review. */
export const zAiReviewApply = z.object({
  items: z
    .array(
      z.object({
        id: z.string().min(1),
        text: z.string().refine((value) => value.trim() !== '', 'Text is required'),
      })
    )
    .min(1)
    .max(200),
})
export type ZAiReviewApply = z.infer<typeof zAiReviewApply>
