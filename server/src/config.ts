import { z } from "zod";

const databaseUrl = z
  .string({ error: "is missing" })
  .trim()
  .refine((value) => ["postgres:", "postgresql:"].includes(URL.parse(value)?.protocol ?? ""), {
    error: "must be a PostgreSQL address that starts with postgresql://",
    abort: true,
  })
  .refine((value) => !/^\*+$/.test(URL.parse(value)?.password ?? ""), {
    error: "has a hidden password (****). Copy the address again, including the real password",
  })
  // Neon's pooled address accepts LISTEN but never delivers anything, so live updates would silently stop.
  .refine((value) => !URL.parse(value)?.hostname.split(".")[0]?.endsWith("-pooler"), {
    error: "must be the direct address. Turn connection pooling off before copying it",
  });

const Config = z.object({
  DATABASE_URL: databaseUrl,
  PORT: z.coerce.number().int().default(3000),
  HTTPS: z.stringbool().default(false),
  TRUST_PROXY: z.coerce.number().int().nonnegative().default(0),
});

/** Errors name the setting and the problem, but never the value: startup errors end up in logs. */
export function readConfig(env: NodeJS.ProcessEnv): z.infer<typeof Config> {
  const result = Config.safeParse(env);
  if (result.success) return result.data;
  throw new Error(result.error.issues.map((issue) => `${issue.path.join(".")} ${issue.message}`).join("\n"));
}
