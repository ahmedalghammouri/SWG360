import { Controller, Get, Post, Patch, Delete, Body, Param, Query, HttpCode } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { UsersService, type Caller, type UserInput } from './users.service';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuditLog } from '../../common/decorators/audit-log.decorator';

/**
 * User administration. Reading the list needs `users:read`; every change needs
 * `users:manage`, stays inside the caller's plant, and can never hand out a role
 * above the caller's own. The `me` routes are each person's own account.
 */
@ApiTags('Users')
@ApiBearerAuth('JWT-auth')
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @RequirePermissions('users:read')
  @ApiOperation({ summary: 'Users of the plant, with search, role and status filters' })
  async findAll(
    @CurrentUser() user: Caller,
    @Query('search') search?: string,
    @Query('role') role?: string,
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.usersService.findAll(user, {
      search,
      role,
      status,
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get('me')
  async getMe(@CurrentUser() user: Caller) {
    return this.usersService.findById(user.id);
  }

  // Assignable users for job-order assignment — everyone below the caller's role
  // in their factory. Gated by production:write so Production Managers/Supervisors
  // can populate the "Assign to" picker without full user-management access.
  @Get('assignable')
  @RequirePermissions('production:write')
  async findAssignable(@CurrentUser() user: Caller) {
    return this.usersService.findAssignable(user.factoryId, user.role);
  }

  @Patch('me')
  async updateMe(
    @CurrentUser() user: Caller,
    @Body() body: {
      name?: string; nameAr?: string; department?: string; jobTitle?: string;
      phone?: string; language?: string; timezone?: string;
      notifyEmail?: boolean; notifyWhatsapp?: boolean; notifySMS?: boolean;
    },
  ) {
    return this.usersService.updateProfile(user.id, body);
  }

  @Patch('me/pin')
  @AuditLog('USER_PIN_SELF')
  @ApiOperation({ summary: 'Set or change your own signature PIN (asks for your password)' })
  async setMyPin(@CurrentUser() user: Caller, @Body() body: { currentPassword?: string; pin?: string }) {
    return this.usersService.setOwnPin(user.id, body?.currentPassword, body?.pin);
  }

  @Get(':id')
  @RequirePermissions('users:read')
  async findOne(@CurrentUser() user: Caller, @Param('id') id: string) {
    return this.usersService.findOne(user, id);
  }

  @Post()
  @RequirePermissions('users:manage')
  @AuditLog('USER_CREATE')
  async create(@CurrentUser() user: Caller, @Body() body: UserInput & { password?: string; pin?: string | null }) {
    return this.usersService.create(user, body ?? {});
  }

  @Patch(':id')
  @RequirePermissions('users:manage')
  @AuditLog('USER_UPDATE')
  async update(@CurrentUser() user: Caller, @Param('id') id: string, @Body() body: UserInput) {
    return this.usersService.update(user, id, body ?? {});
  }

  @Post(':id/password')
  @HttpCode(200)
  @RequirePermissions('users:manage')
  @AuditLog('USER_PASSWORD_RESET')
  @ApiOperation({ summary: 'Give a user a new password and end their open sessions' })
  async resetPassword(@CurrentUser() user: Caller, @Param('id') id: string, @Body() body: { password?: string }) {
    return this.usersService.resetPassword(user, id, body?.password);
  }

  @Post(':id/pin')
  @HttpCode(200)
  @RequirePermissions('users:manage')
  @AuditLog('USER_PIN_SET')
  @ApiOperation({ summary: "Set or clear a user's signature PIN" })
  async setPin(@CurrentUser() user: Caller, @Param('id') id: string, @Body() body: { pin?: string | null }) {
    return this.usersService.setPin(user, id, body?.pin);
  }

  @Post(':id/unlock')
  @HttpCode(200)
  @RequirePermissions('users:manage')
  @AuditLog('USER_UNLOCK')
  async unlock(@CurrentUser() user: Caller, @Param('id') id: string) {
    return this.usersService.unlock(user, id);
  }

  @Post(':id/restore')
  @HttpCode(200)
  @RequirePermissions('users:manage')
  @AuditLog('USER_RESTORE')
  async restore(@CurrentUser() user: Caller, @Param('id') id: string) {
    return this.usersService.restore(user, id);
  }

  @Delete(':id')
  @RequirePermissions('users:manage')
  @AuditLog('USER_REMOVE')
  async remove(@CurrentUser() user: Caller, @Param('id') id: string) {
    await this.usersService.remove(user, id);
    return { message: 'User removed' };
  }
}
