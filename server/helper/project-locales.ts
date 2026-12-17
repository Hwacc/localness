import prisma from '#server/libs/prisma'
import type { LocaleTextCount } from '#shared/utils/locale'

export async function localeTextCounts(
  projectId: number,
  locales: string[]
): Promise<LocaleTextCount[]> {
  if (!locales.length) return []
  const rows = await prisma.localeValue.groupBy({
    by: ['locale'],
    where: {
      locale: { in: locales },
      i18nKey: { projectId },
      OR: [{ draftText: { not: '' } }, { publishedText: { not: '' } }],
    },
    _count: { _all: true },
  })
  return rows.map((row) => ({ locale: row.locale, count: row._count._all }))
}
