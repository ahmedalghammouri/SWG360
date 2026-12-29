import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { StorageService } from '../storage/storage.service';
import { UploadAttachmentDto } from './dto/upload-attachment.dto';
import { FOOTAGE_ENTITY_TYPES } from '../mes/clips.rules';

interface Actor { id: string; factoryId: string | null; name?: string | null }

/**
 * Camera footage (the clip of a safety alert or of a vision inspection) shows
 * people. It is listed, opened and removed only through the clip routes of
 * the safety module, which check who may see cameras and write every opening
 * to the audit trail; here it does not exist.
 */
const FOOTAGE = new Set<string>(FOOTAGE_ENTITY_TYPES);

@Injectable()
export class AttachmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  async list(factoryId: string | null, entityType: string, entityId: string, category?: string) {
    if (FOOTAGE.has(entityType)) return [];
    return this.prisma.attachment.findMany({
      where: {
        ...(factoryId ? { factoryId } : {}),
        entityType,
        entityId,
        ...(category ? { category } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async create(user: Actor, dto: UploadAttachmentDto, file: { originalname: string; mimetype: string; size: number; buffer: Buffer }) {
    const storageKey = await this.storage.save(user.factoryId, file.originalname, file.buffer);
    return this.prisma.attachment.create({
      data: {
        factoryId: user.factoryId ?? '',
        entityType: dto.entityType,
        entityId: dto.entityId,
        category: dto.category === 'INSTRUCTION' ? 'INSTRUCTION' : 'EVIDENCE',
        storageKey,
        originalName: file.originalname,
        mimeType: file.mimetype,
        size: file.size,
        description: dto.description ?? null,
        uploadedById: user.id,
        uploadedByName: user.name ?? null,
      },
    });
  }

  /** Fetch metadata (factory-scoped) for download. */
  async getOne(factoryId: string | null, id: string) {
    const att = await this.prisma.attachment.findFirst({ where: { id, ...(factoryId ? { factoryId } : {}) } });
    if (!att || FOOTAGE.has(att.entityType)) throw new NotFoundException('Attachment not found');
    return att;
  }

  stream(storageKey: string) {
    return this.storage.stream(storageKey);
  }

  async remove(factoryId: string | null, id: string) {
    const att = await this.getOne(factoryId, id);
    await this.prisma.attachment.delete({ where: { id } });
    // A stored file can be shared (the pictures of the process library are stored once per plant).
    if (!(await this.prisma.attachment.count({ where: { storageKey: att.storageKey } }))) await this.storage.delete(att.storageKey);
    return { deleted: true };
  }
}
