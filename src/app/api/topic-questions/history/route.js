import { NextResponse } from 'next/server';
import { requireReadAccess, ValidationError } from '@/lib/api-utils';
import { handleTopicError, readTopicSubject } from '@/lib/topic-question-api';
import { topicHistoryCursor } from '@/lib/topic-question-journal';

export const runtime = 'nodejs';
const pageSize = 15;

export async function GET(request) {
  const denied = requireReadAccess(request);
  if (denied) return denied;
  try {
    const params = request.nextUrl.searchParams;
    const subject = params.get('subject');
    const download = params.get('download') === '1';
    const prefix = subject || !download ? `${readTopicSubject(subject).downloadPrefix}-` : '';
    const before = params.get('before');
    if (before && (!/^[1-9]\d*$/.test(before) || !Number.isSafeInteger(Number(before)))) throw new ValidationError('The history page is invalid.');
    if (download) {
      const cursor = await topicHistoryCursor(subject);
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        async pull(controller) {
          try {
            const event = await cursor.next();
            if (event) controller.enqueue(encoder.encode(JSON.stringify(event) + '\n'));
            else controller.close();
          } catch (error) { await cursor.close().catch(() => {}); controller.error(error); }
        },
        cancel() { return cursor.close(); },
      });
      return new NextResponse(stream, { headers: {
        'Content-Type': 'application/x-ndjson; charset=utf-8',
        'Content-Disposition': `attachment; filename="${prefix}topic-history.jsonl"`,
      } });
    }
    const cursor = await topicHistoryCursor(subject, Number(before));
    const results = await cursor.limit(pageSize + 1).toArray();
    const events = results.slice(0, pageSize);
    return NextResponse.json({ events, next: results.length > pageSize ? events.at(-1).sequence : null });
  } catch (error) { return handleTopicError(error); }
}
