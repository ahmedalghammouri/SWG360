import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { type AssistantEvent, frame } from './assistant.rules';
import { AssistantService } from './assistant.service';
import type { Actor } from './common';

/**
 * The AI assistant. Every route needs the permission to ask it; a
 * conversation is read and removed only by the person it belongs to.
 */
@ApiTags('Assistant')
@ApiBearerAuth('JWT-auth')
@Controller('assistant')
export class AssistantController {
  constructor(private readonly svc: AssistantService) {}

  @Get('status')
  @ApiOperation({ summary: 'Whether the AI assistant is connected on this server, which model answers, its limits, and which readings are open to the caller' })
  status(@CurrentUser() u: Actor) { return this.svc.status(u); }

  @Get('conversations')
  @ApiOperation({ summary: "The caller's own conversations with the assistant, newest first" })
  conversations(@CurrentUser() u: Actor) { return this.svc.conversations(u); }

  @Get('conversations/:id')
  @ApiOperation({ summary: 'One conversation of the caller: each question with its answer, the screens it was read from and how it ended' })
  conversation(@CurrentUser() u: Actor, @Param('id', ParseUUIDPipe) id: string) { return this.svc.conversation(u, id); }

  @Delete('conversations/:id')
  @ApiOperation({ summary: 'Remove a conversation of the caller with its questions and answers' })
  remove(@CurrentUser() u: Actor, @Param('id', ParseUUIDPipe) id: string) { return this.svc.remove(u, id); }

  @Post('chat')
  @HttpCode(200)
  @ApiOperation({ summary: 'Ask a question. Answers as a stream of events (text/event-stream): start, reading, read, text, retract, sources, done. A question that cannot be taken is refused as any other request, before the stream opens' })
  async chat(@CurrentUser() u: Actor, @Body() body: { conversationId?: unknown; question?: unknown; screen?: unknown }, @Res() res: Response) {
    // refusals (no permission, assistant off, empty or too long a question, too many questions) are thrown here, as JSON
    const job = await this.svc.begin(u, body ?? {});
    if (res.destroyed) { job.drop(); return; }

    // the browser left or the person pressed stop: the request to the model is called off
    const stop = new AbortController();
    res.on('close', () => { if (!res.writableEnded) stop.abort(); });

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    // "no-transform" keeps the compression of the API and any proxy on the way from holding the words back
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    const open = () => !res.writableEnded && !res.destroyed;
    const tell = (e: AssistantEvent) => { if (open()) res.write(frame(e)); };
    // a line that says nothing, so that no proxy closes the stream while the model thinks
    const beat = setInterval(() => { if (open()) res.write(': waiting\n\n'); }, 15_000);
    try {
      await job.run(tell, stop.signal);
    } catch {
      tell({ type: 'error', code: 'failed', en: 'The assistant could not answer. Try again.', ar: 'تعذّر على المساعد الإجابة. حاول مرة أخرى.' });
    } finally {
      clearInterval(beat);
      if (open()) res.end();
    }
  }
}
