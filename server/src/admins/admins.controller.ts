import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { parseBigIntId } from '../common/bigint';
import { notFound } from '../common/errors/app.exception';
import { Roles } from '../auth/decorators/roles.decorator';
import { CreateAdminDto, ResetAdminPasswordDto, UpdateAdminStatusDto } from './admins.dto';
import { AdminUserItem, AdminsService } from './admins.service';

function parseAdminId(raw: string): bigint {
  const id = parseBigIntId(raw);
  if (!id) {
    throw notFound('管理员不存在');
  }
  return id;
}

@Roles('SUPER_ADMIN')
@Controller('admins')
export class AdminsController {
  constructor(private readonly adminsService: AdminsService) {}

  @Get()
  async list(): Promise<{ items: AdminUserItem[] }> {
    return this.adminsService.list();
  }

  @Post()
  async create(@Body() dto: CreateAdminDto): Promise<AdminUserItem> {
    return this.adminsService.create(dto);
  }

  @Patch(':id/status')
  async updateStatus(
    @Param('id') id: string,
    @Body() dto: UpdateAdminStatusDto,
  ): Promise<AdminUserItem> {
    return this.adminsService.updateStatus(parseAdminId(id), dto);
  }

  @Post(':id/reset-password')
  @HttpCode(HttpStatus.OK)
  async resetPassword(
    @Param('id') id: string,
    @Body() dto: ResetAdminPasswordDto,
  ): Promise<{ success: boolean }> {
    await this.adminsService.resetPassword(parseAdminId(id), dto.password);
    return { success: true };
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id') id: string): Promise<void> {
    await this.adminsService.remove(parseAdminId(id));
  }
}
