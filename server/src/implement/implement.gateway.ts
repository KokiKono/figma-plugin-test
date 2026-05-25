import { Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, WebSocket } from 'ws';
import type { ImplementRequest, ServerMessage, UserInputRequest } from '@figma-plugin-test/shared';
import { ImplementService } from './implement.service';

/**
 * WebSocket Gateway
 *
 * - ポート 38756 で待ち受け
 * - Figma Plugin UI からの 'implement' メッセージを受信し、
 *   ExecutorService 経由で claude CLI を実行する
 * - stdout チャンクをリアルタイムにクライアントへストリーミング
 */
@WebSocketGateway(38756, {
  // Figma Plugin UI は null origin で接続してくるため全許可
  cors: { origin: '*' },
})
export class ImplementGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  server!: Server;

  private readonly logger = new Logger(ImplementGateway.name);

  constructor(private readonly implementService: ImplementService) {}

  afterInit(_server: Server) {
    this.logger.log('WebSocket Gateway initialized on port 38756');
  }

  handleConnection(client: WebSocket) {
    this.logger.log('Client connected');
    this.safeSend(client, { type: 'connected' });
  }

  handleDisconnect(_client: WebSocket) {
    this.logger.log('Client disconnected');
  }

  // -------------------------------------------------------------------------
  // 'implement' メッセージハンドラ
  // -------------------------------------------------------------------------
  @SubscribeMessage('implement')
  async handleImplement(
    @MessageBody() data: ImplementRequest,
    @ConnectedSocket() client: WebSocket,
  ): Promise<void> {
    this.logger.log(`Received implement request: ${data.nodeName}`);

    await this.implementService.run(data, (msg: ServerMessage) => {
      this.safeSend(client, msg);
    });

    // run() が中断で終わった場合（exitCode < 0）は stopped を送信済み
    // → implement.service.ts 側で exitCode を見て分岐させる
  }

  // -------------------------------------------------------------------------
  // 'stop' メッセージハンドラ
  // -------------------------------------------------------------------------
  @SubscribeMessage('stop')
  handleStop(@ConnectedSocket() client: WebSocket): void {
    this.logger.log('Stop requested by client');
    this.implementService.abort();
    // プロセスが close されたら implement の run() が終了し
    // exitCode < 0 → stopped メッセージを送る
    this.safeSend(client, { type: 'stopped' });
  }

  // -------------------------------------------------------------------------
  // 'user_input' メッセージハンドラ
  // UI でユーザーが入力したテキストを claude の stdin へ転送する
  // -------------------------------------------------------------------------
  @SubscribeMessage('user_input')
  handleUserInput(
    @MessageBody() data: UserInputRequest,
    @ConnectedSocket() _client: WebSocket,
  ): void {
    this.logger.log(`User input received: ${JSON.stringify(data.text)}`);
    this.implementService.sendInput(data.text);
  }

  // -------------------------------------------------------------------------
  // Private helpers
  // -------------------------------------------------------------------------

  /** クライアントが OPEN 状態の場合のみ送信する */
  private safeSend(client: WebSocket, msg: ServerMessage): void {
    if (client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify(msg));
    }
  }
}
