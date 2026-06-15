import { NestFactory } from '@nestjs/core';
import { WsAdapter } from '@nestjs/platform-ws';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    logger: ['log', 'warn', 'error'],
  });

  // ネイティブ WebSocket アダプターを使用（socket.io 不要）
  app.useWebSocketAdapter(new WsAdapter(app));

  // Plugin UI は file://（origin = null）から fetch するため CORS を許可
  app.enableCors();

  // HTTP サーバー（ヘルスチェック用）
  const port = process.env.PORT ?? 3000;
  await app.listen(port);

  console.log(`\n🟢 NestJS server listening on http://localhost:${port}`);
  console.log(`🔌 WebSocket Gateway  ws://localhost:38756\n`);
}

bootstrap();
