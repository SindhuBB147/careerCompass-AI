import {
  BadRequestException, CallHandler, ExecutionContext, HttpStatus, Injectable, NestInterceptor, PayloadTooLargeException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Observable } from 'rxjs';
import { DomainException } from '../../../common/filters/domain.exception';
import { MAX_ATTACHMENT_BYTES } from '../services/attachment-text-extractor.service';

// No storage/dest option: multer's default memory storage, so nothing touches disk.
const MulterFileInterceptor = FileInterceptor('file', {
  limits: { fileSize: MAX_ATTACHMENT_BYTES, files: 1, fields: 5, parts: 8 },
});

/**
 * Nest's FileInterceptor with a hard 10 MB cap. Multer stops reading the
 * upload once the cap is passed, so an oversized file is never fully
 * buffered. Multer's errors are rethrown as DomainExceptions, so the client
 * gets the API's usual { code, message } envelope instead of a generic 413
 * or 400.
 */
@Injectable()
export class AttachmentUploadInterceptor implements NestInterceptor {
  private readonly inner = new MulterFileInterceptor();

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    try {
      return await this.inner.intercept(context, next);
    } catch (err) {
      if (err instanceof PayloadTooLargeException) {
        throw new DomainException('ATTACHMENT_TOO_LARGE', 'Files can be at most 10 MB.', HttpStatus.PAYLOAD_TOO_LARGE);
      }
      if (err instanceof BadRequestException) {
        throw new DomainException('VALIDATION_ERROR', 'Attach one file at a time, in a field named "file".', HttpStatus.BAD_REQUEST);
      }
      throw err;
    }
  }
}
