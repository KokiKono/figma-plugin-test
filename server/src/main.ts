import { NestFactory } from '@nestjs/core';
import { WsAdapter } from '@nestjs/platform-ws';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: ['log', 'warn', 'error'],
  });

  // /preview は base64 画像を含むため、デフォルト 100kb では足りない。
  // 画像は customHtmlMain 側で総量を制限済みだが、余裕を持って上限を引き上げる。
  app.useBodyParser('json', { limit: '50mb' });
  app.useBodyParser('urlencoded', { extended: true, limit: '50mb' });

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
