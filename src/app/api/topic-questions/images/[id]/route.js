import { NextResponse } from 'next/server';
import { jsonError, requireReadAccess, unexpectedError } from '@/lib/api-utils';
import { readTopicImage } from '@/lib/topic-question-images';

export const runtime = 'nodejs';

export async function GET(request, { params }) {
  const denied = requireReadAccess(request);
  if (denied) return denied;
  const { id } = await params;
  if (!/^[a-f0-9]{64}$/.test(id)) return jsonError('Diagram not found.', 404);
  try {
    const asset = await readTopicImage(id);
    if (!asset) return jsonError('Diagram not found.', 404);
    return new NextResponse(new Uint8Array(asset.data), { headers: { 'Content-Type': asset.contentType } });
  } catch (error) {
    console.error('Topic-wise image:', error.name);
    return unexpectedError();
  }
}
