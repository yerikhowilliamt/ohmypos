import {
  CreateEmployeePointEntrySchema,
  EmployeePointHistoryQuerySchema,
} from '@ohmypos/api-contracts';
import { createZodDto } from 'nestjs-zod';

export class CreateEmployeePointEntryDto extends createZodDto(
  CreateEmployeePointEntrySchema,
) {}
export class EmployeePointHistoryQueryDto extends createZodDto(
  EmployeePointHistoryQuerySchema,
) {}
