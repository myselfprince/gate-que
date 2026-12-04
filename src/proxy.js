import { NextResponse } from 'next/server';
import { hasValidSession, isAuthRequired, SESSION_COOKIE } from '@/lib/auth';
import { isQuestionLink, questionLoginHref } from '@/lib/question-links.mjs';

export function proxy(request) {
  if (!isAuthRequired()) return NextResponse.next();

  const { pathname } = request.nextUrl;
  if (pathname.startsWith('/api/gatemock/') && !pathname.startsWith('/api/gatemock/admin')) return NextResponse.next();
  if (pathname.startsWith('/login') || pathname.startsWith('/api/auth/')) return NextResponse.next();
  const linked = isQuestionLink(pathname, request.nextUrl.searchParams);
  if (request.cookies.has(SESSION_COOKIE) && (!linked || hasValidSession(request))) return NextResponse.next();

  if (pathname.startsWith('/api/')) {
    return NextResponse.json({ success: false, error: 'Authentication is required.' }, { status: 401 });
  }

  const loginUrl = new URL(linked ? questionLoginHref(pathname + request.nextUrl.search) : '/login', request.url);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ['/', '/subjectwiseallque/:path*', '/topicwise/:path*', '/course-outline/:path*', '/gatemock/admin/:path*', '/scraper/:path*', '/scraped-view/:path*', '/status/:path*', '/pdf-tracker/:path*', '/gateyearpaperpdf/:path*', '/gatetopicanswers/:path*', '/kmap-maker/:path*', '/diagram-maker/:path*', '/api/:path*']
};
