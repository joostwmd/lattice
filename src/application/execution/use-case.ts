import type { input, output, ZodType } from "zod";
import { LatticeError, type LatticeErrorCode } from "../../domain/errors.js";
import type { Result } from "./result.js";

type ObjectSchema = ZodType<Record<string, unknown>, Record<string, unknown>>;

interface UseCaseArgs<Schema extends ObjectSchema, Dependencies extends object> {
  readonly schema: Schema;
  readonly input: Readonly<input<Schema>>;
  readonly dependencies: Dependencies;
}

export abstract class UseCase<
  Schema extends ObjectSchema,
  Dependencies extends object,
  Value,
  Failure extends LatticeErrorCode,
> {
  protected readonly dependencies: Dependencies;
  protected abstract readonly unexpectedError: LatticeErrorCode;
  private readonly schema: Schema;
  private readonly input: Readonly<input<Schema>>;

  protected constructor(args: UseCaseArgs<Schema, Dependencies>) {
    this.schema = args.schema;
    this.input = args.input;
    this.dependencies = args.dependencies;
  }

  protected abstract handle(input: Readonly<output<Schema>>): Promise<Result<Value, Failure>>;

  async execute(): Promise<Result<Value, Failure | "INVALID_USE_CASE_INPUT">> {
    try {
      const parsed = await this.schema.safeParseAsync(this.input);
      if (!parsed.success) {
        return {
          ok: false,
          error: new LatticeError({ code: "INVALID_USE_CASE_INPUT", cause: parsed.error }),
        };
      }
      return await this.handle(parsed.data);
    } catch (cause) {
      if (cause instanceof LatticeError) throw cause;
      throw new LatticeError({ code: this.unexpectedError, cause });
    }
  }
}
