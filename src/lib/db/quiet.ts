// A failed query's error (DrizzleQueryError) carries its bound values (a lead's email, a car's notes), and an uncaught error is printed to
// Workers Logs. Every query run straight on getDb() goes through this (kept apart from ./index so a test that stands in for the database keeps it): rethrown with `what` only.
export const quiet = <R,>(q: PromiseLike<R>, what: string): Promise<R> =>
  Promise.resolve(q).catch(() => {
    throw new Error(`${what} failed`);
  });
