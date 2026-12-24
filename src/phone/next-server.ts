/** Les routes de l'ordinateur servent telles quelles sur le téléphone : il leur suffit de ceci */
export const NextResponse = {
  json: (body: unknown, init?: ResponseInit) =>
    new Response(JSON.stringify(body), { ...init, headers: { "Content-Type": "application/json", ...(init?.headers as Record<string, string>) } }),
};
