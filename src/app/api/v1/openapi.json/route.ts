import { buildOpenApiDocument } from '@/infrastructure/openapi/document';

export const dynamic = 'force-static';

export function GET(): Response {
  return Response.json(buildOpenApiDocument());
}
