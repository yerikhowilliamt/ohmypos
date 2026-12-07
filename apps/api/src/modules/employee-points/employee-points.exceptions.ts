import { BadRequestException } from '@nestjs/common';

export class PointRecipientNotActiveKasirException extends BadRequestException {
  constructor() {
    super('Poin hanya bisa diberikan ke kasir yang masih aktif.');
    this.name = 'PointRecipientNotActiveKasirException';
  }
}
