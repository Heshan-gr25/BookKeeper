// Token storage is shared between the customer workspace and the admin
// backoffice. The admin scope uses separate keys so both sessions can coexist.
export {
  getStoredTokens,
  saveStoredTokens,
  clearStoredTokens,
  getStoredAdminTokens,
  saveStoredAdminTokens,
  clearStoredAdminTokens,
} from "./client";
