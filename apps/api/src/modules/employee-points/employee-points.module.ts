import { Module } from '@nestjs/common';
import { EmployeePointsController } from './employee-points.controller';
import { EmployeePointsService } from './employee-points.service';

@Module({
  controllers: [EmployeePointsController],
  providers: [EmployeePointsService],
})
export class EmployeePointsModule {}
