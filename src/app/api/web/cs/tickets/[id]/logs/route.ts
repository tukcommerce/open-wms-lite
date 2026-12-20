import { addCsTicketNote, csNoteSchema } from '@/app/api/agent/_lib/cs-tickets'
import { errorResponse, ok } from '@/app/api/agent/_lib/response'
import { assertCsId, parseCsBody, readCsJson, requireCsActor } from '../../../_lib'

/** POST /api/web/cs/tickets/{id}/logs {note} — 처리 메모를 타임라인에 누적한다. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const actor = await requireCsActor()
    const { id } = await params
    const body = await readCsJson(request)
    const input = parseCsBody(csNoteSchema, body, '메모 값이 올바르지 않습니다')
    const result = await addCsTicketNote(actor, assertCsId(id), input)
    return ok(result, 201)
  } catch (err) {
    return errorResponse(err)
  }
}
