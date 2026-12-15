import { completeMediaUpload } from "@scopesnap/api";
import { idSchema, uploadCompleteSchema } from "@scopesnap/validators";
import { TRPCError } from "@trpc/server";
import { createContext } from "@/server/context";

function statusFor(code: TRPCError["code"]): number {
  if (code === "UNAUTHORIZED") {
    return 401;
  }
  if (code === "FORBIDDEN") {
    return 403;
  }
  if (code === "NOT_FOUND") {
    return 404;
  }
  if (code === "PRECONDITION_FAILED") {
    return 412;
  }
  if (code === "BAD_REQUEST") {
    return 400;
  }
  return 500;
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!idSchema.safeParse(id).success) {
    return Response.json({ error: "The upload completion was not valid." }, { status: 400 });
  }

  const session = await createContext();
  if (!session.userId || !session.organizationId || !session.membership) {
    return Response.json({ error: "Sign in to finish an upload." }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "The upload completion was not valid." }, { status: 400 });
  }
  const parsed = uploadCompleteSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "The upload completion was not valid." }, { status: 400 });
  }

  try {
    const result = await completeMediaUpload(
      {
        organizationId: session.organizationId,
        userId: session.userId,
        role: session.membership.role,
      },
      id,
      parsed.data,
    );
    return Response.json(result);
  } catch (error) {
    if (error instanceof TRPCError) {
      return Response.json({ error: error.message }, { status: statusFor(error.code) });
    }
    return Response.json({ error: "The upload could not be finished." }, { status: 500 });
  }
}
