import { Controller, HttpCode, Param, ParseUUIDPipe, Post } from "@nestjs/common";
import { Ctx, CrudController } from "@snipet/server-common";
import { Role } from "@snipet/shared";

import { AppContext } from "#src/common/context/app-context.js";
import { Private, UserAuth } from "#src/common/decorators/auth.decorator.js";

import { createTenantMemberSchema, findTenantMembersSchema, updateTenantMemberSchema } from "./tenant-member.dto.js";
import { TenantMemberEntity } from "./tenant-member.entity.js";
import { TenantMemberService } from "./tenant-member.service.js";

/** The members of the caller's tenant, each with their user. */
@Private(UserAuth(Role.Admin))
@Controller("members")
export class TenantMemberController extends CrudController<TenantMemberEntity, AppContext>({
  create: createTenantMemberSchema,
  update: updateTenantMemberSchema,
  filter: findTenantMembersSchema,
}) {
  constructor(override readonly service: TenantMemberService) {
    super(service);
  }

  /** The root only, checked by the service: the member, an admin, becomes the root and the caller an admin. */
  @Post(":id/transfer-root")
  @HttpCode(204)
  transferRoot(@Ctx() ctx: AppContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.service.transferRoot(ctx, id);
  }
}
