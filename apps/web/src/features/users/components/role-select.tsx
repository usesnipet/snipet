import { FormSelect } from "@/components/form/select";

import { Role } from "@snipet/shared";

/** The roles a member can be given, highest first; the root only changes hands by transfer. */
const OPTIONS = [
  { label: "Admin", value: Role.Admin },
  { label: "Maintainer", value: Role.Maintainer },
  { label: "User", value: Role.User },
];

type RoleSelectProps = {
  name: string;
  label?: string;
  disabled?: boolean;
  fieldclassname?: string;
};

export function RoleSelect({ name, label = "Role", disabled, fieldclassname }: RoleSelectProps) {
  return (
    <FormSelect
      name={name}
      label={label}
      options={OPTIONS}
      placeholder="Select a role"
      disabled={disabled}
      fieldclassname={fieldclassname}
    />
  );
}
