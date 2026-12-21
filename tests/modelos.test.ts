import { describe, expect, it } from "vitest";
import { readWorkersAiOutput, WorkersAiLlm, type WorkersAiBinding } from "../src/core/llm";

const claimJson = JSON.stringify({ claims: [] });

describe("2.9 · salida de Workers AI en los dos formatos", () => {
  it("lee el formato clásico { response }", () => {
    expect(readWorkersAiOutput({ response: claimJson }).content).toBe(claimJson);
  });
  it("lee el formato compatible con OpenAI y su motivo de parada", () => {
    const r = readWorkersAiOutput({ choices: [{ message: { content: claimJson }, finish_reason: "length" }], usage: { prompt_tokens: 10, completion_tokens: 5 } });
    expect(r.content).toBe(claimJson);
    expect(r.finish).toBe("length");
    expect(r.usage?.completion_tokens).toBe(5);
  });
  it("quita el razonamiento interno <think>", () => {
    expect(readWorkersAiOutput({ choices: [{ message: { content: `<think>pienso {x}</think>\n${claimJson}` } }] }).content).toBe(claimJson);
    expect(readWorkersAiOutput({ choices: [{ message: { content: `pienso {x}</think>${claimJson}` } }] }).content).toBe(claimJson);
  });
});

describe("2.9 · peticiones según el modelo", () => {
  const calls: Record<string, unknown>[] = [];
  const fake = (reply: (inputs: Record<string, unknown>) => unknown): WorkersAiBinding => ({
    run: async (_m: string, inputs: Record<string, unknown>) => { calls.push(inputs); return reply(inputs); },
  } as WorkersAiBinding);

  it("el modelo actual se llama igual que antes", async () => {
    calls.length = 0;
    const llm = new WorkersAiLlm(fake(() => ({ response: { claims: [] } })), "@cf/meta/llama-3.1-8b-instruct-fp8-fast", "@cf/meta/llama-3.1-8b-instruct-fp8-fast");
    await llm.extractClaims("El paro juvenil fue del 15 % en 2024 en España.", 3, "ES");
    expect(calls[0]?.max_tokens).toBe(2048);
    expect(calls[0]?.chat_template_kwargs).toBeUndefined();
  });

  it("los modelos que razonan reciben más margen y la opción de no mostrar el razonamiento; cuenta tokens", async () => {
    calls.length = 0;
    const llm = new WorkersAiLlm(fake(() => ({ choices: [{ message: { content: claimJson }, finish_reason: "stop" }], usage: { prompt_tokens: 100, completion_tokens: 20 } })), "@cf/zai-org/glm-4.7-flash", "@cf/zai-org/glm-4.7-flash");
    await llm.extractClaims("El paro juvenil fue del 15 % en 2024 en España.", 3, "ES");
    expect(calls[0]?.max_tokens).toBe(4096);
    expect(calls[0]?.chat_template_kwargs).toEqual({ enable_thinking: false });
    expect(llm.usage).toEqual({ calls: 1, prompt_tokens: 100, completion_tokens: 20, truncated: 0 });
  });

  it("si el modelo rechaza la opción de razonamiento, repite sin ella", async () => {
    calls.length = 0;
    const llm = new WorkersAiLlm(fake((i) => {
      if (i.chat_template_kwargs) throw new Error("400 Invalid input: additional properties chat_template_kwargs");
      return { choices: [{ message: { content: claimJson } }] };
    }), "@cf/google/gemma-4-26b-a4b-it", "@cf/google/gemma-4-26b-a4b-it");
    await llm.extractClaims("El paro juvenil fue del 15 % en 2024 en España.", 3, "ES");
    expect(calls).toHaveLength(2);
    expect(calls[1]?.chat_template_kwargs).toBeUndefined();
  });
});
