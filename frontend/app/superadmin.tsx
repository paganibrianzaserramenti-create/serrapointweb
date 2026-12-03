import { Redirect } from "expo-router";

/** Vecchio indirizzo: reindirizza al pannello Super Admin ufficiale (/super-admin). */
export default function SuperAdminLegacyRedirect() {
  return <Redirect href="/super-admin" />;
}
