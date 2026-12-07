import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ReqUser } from '../../common/decorators/req-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { RoleGuard } from '../../common/guards/role.guard';
import { EmployeePointsService } from './employee-points.service';
import {
  CreateEmployeePointEntryDto,
  EmployeePointHistoryQueryDto,
} from './employee-points.dto';

/** Employee points (ADR-027): OWNER-only, for ranking and evaluation. */
@ApiTags('employee-points')
@Controller('employee-points')
@UseGuards(RoleGuard)
@Roles('OWNER')
export class EmployeePointsController {
  constructor(private readonly employeePointsService: EmployeePointsService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Give or deduct points for an active KASIR' })
  @ApiResponse({ status: 400, description: 'Recipient is not an active KASIR' })
  @ApiResponse({ status: 404, description: 'Recipient not found' })
  create(
    @ReqUser('sub') giverId: string,
    @Body() dto: CreateEmployeePointEntryDto,
  ) {
    return this.employeePointsService.create(giverId, dto);
  }

  @Get('leaderboard')
  @ApiOperation({ summary: 'Active KASIR ranked by point balance' })
  leaderboard() {
    return this.employeePointsService.leaderboard();
  }

  @Get()
  @ApiOperation({ summary: "One user's point entries, newest first" })
  history(@Query() query: EmployeePointHistoryQueryDto) {
    return this.employeePointsService.history(query);
  }
}
