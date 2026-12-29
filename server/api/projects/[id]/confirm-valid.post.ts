import { numericID } from '#server/helper/id'
import { requireTeamMember } from '#server/helper/access'
import { readZodBody } from '#server/helper/validate'
import { confirmValidLocales } from '#server/helper/confirm-valid'
import { zConfirmValid } from '#shared/schemas'

/**
 * @route POST /api/projects/:id/confirm-valid
 * @description Confirm that selected outdated translations still hold against
 * the current source text: re-stamp their source fingerprint and snapshot, leave
 * the text alone. Rows that are not currently outdated are skipped, not errored.
 * One endpoint for the drawer's per-language button and the table's bulk action.
 * @access Private (team member)
 */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'Missing project id' })
  }
  const nID = numericID(id)
  const { userId } = await requireTeamMember(event, nID)
  const body = await readZodBody(event, zConfirmValid.parse)
  return confirmValidLocales(nID, body.keys, { userId })
})
