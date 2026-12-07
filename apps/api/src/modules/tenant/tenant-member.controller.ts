import { Controller } from "@nestjs/common";
import { CrudController } from "@snipet/server-common";
import { Role } from "@snipet/shared";

import { AppContext } from "#src/common/context/app-context.js";
import { Private, UserAuth } from "#src/common/decorators/auth.decorator.js";

import { createTenantMemberSchema, findTenantMembersSchema, updateTenantMemberSchema } from "./tenant-member.dto.js";
import { TenantMember } from "./tenant-member.entity.js";
import { TenantMemberService } from "./tenant-member.service.js";

/** The members of the caller's tenant, each with their user. */
@Private(UserAuth(Role.Admin))
@Controller("members")
export class TenantMemberController extends CrudController<TenantMember, AppContext>({
  create: createTenantMemberSchema,
  update: updateTenantMemberSchema,
  filter: findTenantMembersSchema,
}) {
  constructor(service: TenantMemberService) {
    super(service);
  }
}
