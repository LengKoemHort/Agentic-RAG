import { User, UserRole } from "@/types/user-type";

export const groupToRoleMap: Record<string, UserRole> = {
  SuperAdmin: UserRole.SUPERADMIN,
  Admin: UserRole.ADMIN,
  UserDownload: UserRole.DOWNLOADER,
  User: UserRole.USER,
};

/**
 * Debug helper to log user role information
 */
export const debugUserRoles = (user: User | null): void => {
  if (typeof window === "undefined") return; // Only log in browser
  
  if (!user) {
    console.log("[UserRoles] No user");
    return;
  }
  
  console.group("[UserRoles Debug]");
  console.log("User:", user.username);
  console.log("Groups:", user.groups);
  console.log("Group mappings:", user.groups?.map(g => ({
    group: g,
    mapped: groupToRoleMap[g as string]
  })));
  console.log("isSuperAdmin:", isSuperAdmin(user));
  console.log("hasDocumentManagementPrivilege:", hasDocumentManagementPrivilege(user));
  console.log("hasAdminPrivilege:", hasAdminPrivilege(user));
  console.log("hasDownloadPrivilege:", hasDownloadPrivilege(user));
  console.groupEnd();
};

/**
 * Check if user is SUPERADMIN - they have all permissions
 */
export const isSuperAdmin = (user: User | null): boolean => {
  if (!user || !Array.isArray(user.groups)) return false;
  
  // Check if user has SUPERADMIN role in their groups
  for (const group of user.groups) {
    if (groupToRoleMap[group as string] === UserRole.SUPERADMIN) {
      return true;
    }
  }
  return false;
};

/**
 * Get user role from their groups
 * @param user - User object
 * @returns The highest level role the user has
 */
export function getUserRole(user: User): UserRole {
  if (!user.groups) return UserRole.USER;

  for (const group of user.groups) {
    if (groupToRoleMap[group as string]) {
      return groupToRoleMap[group as string];
    }
  }
  return UserRole.USER;
}

export const hasRole = (user: User | null, role: UserRole): boolean => {
  if (!user || !Array.isArray(user.groups)) return false;

  // SUPERADMIN has all roles
  if (isSuperAdmin(user)) return true;

  // Check if user has any group that maps to the specified role
  for (const group of user.groups) {
    if (groupToRoleMap[group] === role) {
      return true;
    }
  }
  return false;
};

// New function to check if user has document management privileges
export const hasDocumentManagementPrivilege = (user: User | null): boolean => {
  if (!user || !Array.isArray(user.groups)) return false;
  
  // SUPERADMIN has all privileges
  if (isSuperAdmin(user)) return true;
  
  // ADMIN can manage documents
  // Check if user has any group that maps to SUPERADMIN or ADMIN roles
  for (const group of user.groups) {
    const mappedRole = groupToRoleMap[group];
    if (mappedRole === UserRole.ADMIN) {
      return true;
    }
  }
  return false;
};

// New function to check if user has upload privilege
export const hasUploadPrivilege = (user: User | null): boolean => {
  return hasDocumentManagementPrivilege(user);
};

// New function to check if user has update privilege
export const hasUpdatePrivilege = (user: User | null): boolean => {
  return hasDocumentManagementPrivilege(user);
};

// New function to check if user has delete privilege
export const hasDeletePrivilege = (user: User | null): boolean => {
  return hasDocumentManagementPrivilege(user);
};

// New function to check if user has download privilege
export const hasDownloadPrivilege = (user: User | null): boolean => {
  if (!user || !Array.isArray(user.groups)) return false;
  
  // SUPERADMIN has all privileges
  if (isSuperAdmin(user)) return true;
  
  // ADMIN and DOWNLOADER can download
  for (const group of user.groups) {
    const mappedRole = groupToRoleMap[group];
    if (mappedRole === UserRole.ADMIN || mappedRole === UserRole.DOWNLOADER) {
      return true;
    }
  }
  return false;
};

// New function to check if user has admin privileges
export const hasAdminPrivilege = (user: User | null): boolean => {
  if (!user || !Array.isArray(user.groups)) return false;
  
  // SUPERADMIN has all privileges including admin
  if (isSuperAdmin(user)) return true;
  
  // Check if user has ADMIN role
  for (const group of user.groups) {
    if (groupToRoleMap[group] === UserRole.ADMIN) {
      return true;
    }
  }
  return false;
};
