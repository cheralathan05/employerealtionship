import { Body, Controller, HttpCode, HttpStatus, Post, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { publicInquirySchema } from '@tekzow/shared';
import { Request } from 'express';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { PrismaService } from '../prisma/prisma.service';

@Controller('public')
export class PublicController {
  constructor(private readonly prisma: PrismaService) {}

  @Post('inquiries')
  @HttpCode(HttpStatus.CREATED)
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  async submitInquiry(
    @Req() req: Request,
    @Body(new ZodValidationPipe(publicInquirySchema))
    body: {
      fullName: string;
      workEmail: string;
      companyName: string;
      teamSize: string;
      topic: string;
      message: string;
    },
  ) {
    const inquiryRef = `INQ-${Date.now().toString(36).toUpperCase()}-${Math.random()
      .toString(36)
      .slice(2, 6)
      .toUpperCase()}`;

    const created = await this.prisma.publicInquiry.create({
      data: {
        inquiryRef,
        fullName: body.fullName,
        workEmail: body.workEmail.toLowerCase(),
        companyName: body.companyName,
        teamSize: body.teamSize,
        topic: body.topic,
        message: body.message,
        ipAddress: req.ip ?? null,
      },
      select: {
        id: true,
        inquiryRef: true,
        companyName: true,
        topic: true,
        createdAt: true,
      },
    });

    return {
      ...created,
      message: 'Inquiry recorded cleanly for Tekzow review.',
    };
  }
}
