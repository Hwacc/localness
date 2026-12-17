import prisma from '#server/libs/prisma'
import { numericID } from '#server/helper/id'
import { readZodBody } from '#server/helper/validate'
import { requireProjectOwner } from '#server/helper/access'
import { assertSourceLocale, PROJECT_SETTINGS_OMIT } from '#server/helper/i18n'
import { projectLocales } from '#server/helper/api-delivery'
import { localeTextCounts } from '#server/helper/project-locales'
import { DEFAULT_LOCALE_FALLBACK } from '#shared/constants'
import {
  normalizeLocaleList,
  packProjectLocales,
  presentSettings,
  readLocaleConfig,
  reviewLocaleChange,
} from '#shared/utils/locale'

/**
 * @route POST /api/project/:id
 * @description Update a project
 * @access Private
 */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Missing id',
    })
  }
  const nID = numericID(id)
  if (isNaN(nID)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Invalid id format',
    })
  }

  await requireProjectOwner(event, nID)

  const { name, description, settings } = await readZodBody(
    event,
    zProject.parse
  )
  if (!name) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Missing name',
    })
  }

  if (settings) {
    const {
      locales: localeInput,
      localeLabels,
      acknowledgeLocaleRemoval,
      ...columns
    } = settings

    let storedLocales: ReturnType<typeof packProjectLocales> | undefined
    if (!localeInput && localeLabels) {
      const current = await prisma.projectSettings.findUnique({
        where: { projectID: nID },
        select: { locales: true },
      })
      const codes = readLocaleConfig(current?.locales).codes
      if (codes) storedLocales = packProjectLocales(codes, localeLabels)
    }
    if (localeInput) {
      const normalized = normalizeLocaleList(localeInput)
      if (!normalized.ok) {
        throw createError({
          statusCode: 400,
          statusMessage: normalized.message,
        })
      }
      const current = await prisma.projectSettings.findUnique({
        where: { projectID: nID },
        select: { locales: true, localeFallback: true },
      })
      const previous = readLocaleConfig(current?.locales).codes ?? []
      const source =
        columns.localeFallback ||
        current?.localeFallback ||
        DEFAULT_LOCALE_FALLBACK
      const removed = previous.filter(
        (code) => !normalized.codes.includes(code)
      )
      const review = reviewLocaleChange({
        previous,
        next: normalized.codes,
        sourceLocale: source,
        counts: await localeTextCounts(nID, removed),
        acknowledged: acknowledgeLocaleRemoval === true,
      })
      if (!review.ok) {
        throw createError({
          statusCode: review.status,
          statusMessage: review.message,
          data: review.affected ? { locales: review.affected } : undefined,
        })
      }
      storedLocales = packProjectLocales(normalized.codes, localeLabels)
    } else if (columns.localeFallback) {
      // A client that only changes the source language is still held to the
      // list this project already publishes.
      const locales = await projectLocales(nID)
      if (locales.length) assertSourceLocale(columns.localeFallback, locales)
    }

    await prisma.projectSettings.upsert({
      where: {
        projectID: nID,
      },
      create: {
        projectID: nID,
        ocrLanguage: columns.ocrLanguage ?? 'eng',
        ocrEngine: columns.ocrEngine ?? 1,
        prompt: columns.prompt ?? '',
        ...(storedLocales ? { locales: storedLocales } : {}),
        ...(columns.localeFallback
          ? { localeFallback: columns.localeFallback }
          : {}),
      },
      update: {
        ...columns,
        ...(storedLocales ? { locales: storedLocales } : {}),
      },
    })
  }

  const updatedProject = await prisma.project.update({
    where: {
      id: nID,
    },
    data: {
      name,
      description,
    },
    select: {
      id: true,
      name: true,
      description: true,
      updatedAt: true,
      teamId: true,
      settings: {
        omit: PROJECT_SETTINGS_OMIT,
      },
    },
  })

  return {
    ...updatedProject,
    settings: updatedProject.settings
      ? presentSettings(updatedProject.settings)
      : updatedProject.settings,
  }
})
