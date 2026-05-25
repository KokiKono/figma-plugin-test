import { Injectable, Logger } from '@nestjs/common';
import type { ImplementRequest, ServerMessage } from '@figma-plugin-test/shared';
import { ExecutorService } from '../executor/executor.service';

@Injectable()
export class ImplementService {
  private readonly logger = new Logger(ImplementService.name);

  constructor(private readonly executor: ExecutorService) {}

  /**
   * claude CLI を実行し、出力を ServerMessage ストリームとして通知する。
   */
  async run(
    request: ImplementRequest,
    send: (msg: ServerMessage) => void,
  ): Promise<void> {
    this.logger.log(`Running implementation for node: ${request.nodeName} (${request.nodeId})`);

    const prompt = this.buildPrompt(request);

    let exitCode: number;
    try {
      exitCode = await this.executor.execute(
        { prompt, cwd: request.cwd || undefined, branch: request.branch || undefined },
        (chunk) => { send({ type: 'output', chunk }); },
        (chunk) => { send({ type: 'claude_log', chunk }); },
      );
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`Execution error: ${message}`);
      send({ type: 'error', message });
      return;
    }

    send({ type: 'done', exitCode });
  }

  /** 実行中の claude プロセスを中断する */
  abort(): void {
    this.executor.abort();
  }

  /** 実行中の claude プロセスの stdin へテキストを送る */
  sendInput(text: string): void {
    this.executor.sendInput(text);
  }

  // ---------------------------------------------------------------------------
  // Private
  // ---------------------------------------------------------------------------

  private buildPrompt(req: ImplementRequest): string {
    return [
      `You are a frontend engineer implementing a React component from a Figma design.`,
      ``,
      `Node information:`,
      `- Name: ${req.nodeName}`,
      `- Type: ${req.nodeType}`,
      `- ID:   ${req.nodeId}`,
      ``,
      req.plan,
      ``,
      `Please implement the component now. Follow the existing project conventions.`,
    ].join('\n');
  }
}
