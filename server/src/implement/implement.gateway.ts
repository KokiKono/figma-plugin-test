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
import type { ImplementRequest, ServerMessage } from '@figma-plugin-test/shared';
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
