export function GET() {
  return Response.json(
    {
      error: "Not implemented",
      phase: "Jobber OAuth is planned for Phase 8. No token exchange runs here.",
    },
    { status: 501 },
  );
}
