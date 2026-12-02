import {
  CategoryAccess,
  Group,
  MapCategory,
  NetworkMap,
  ROLE_PRIORITY,
  User,
  UserRole,
} from '../types';

export interface EffectiveCategoryAccessEntry {
  categoryId: string;
  categoryName: string;
  access: 'RW' | 'RO';
  sourceGroupId: string | null;
  sourceGroupName: string;
  inheritedFromCategoryName?: string | null;
}

export interface EffectiveCategoryAccessDetail {
  access: CategoryAccess;
  sourceGroupId: string | null;
  sourceGroupName: string;
  inheritedFromCategoryName: string | null;
}

export function getUserDirectGroupIds(user?: Pick<User, 'groupId' | 'groupIds'> | null): string[] {
  if (!user) return [];
  const ids = new Set<string>();
  if (Array.isArray(user.groupIds)) {
    for (const id of user.groupIds) {
      if (id) ids.add(id);
    }
  }
  if (user.groupId) ids.add(user.groupId);
  return Array.from(ids);
}

export function getEffectiveGroupsForGroupIds(directGroupIds: string[], allGroups: Group[]): Group[] {
  if (!Array.isArray(directGroupIds) || directGroupIds.length === 0) return [];
  const resultGroupIds = new Set<string>();

  function addWithDescendants(gId: string) {
    if (!gId || resultGroupIds.has(gId)) return;
    resultGroupIds.add(gId);
    for (const child of allGroups) {
      if (child.parentId === gId) {
        addWithDescendants(child.id);
      }
    }
  }

  for (const id of directGroupIds) {
    addWithDescendants(id);
  }
  return allGroups.filter(g => resultGroupIds.has(g.id));
}

export function getUserEffectiveGroups(user: User | null | undefined, allGroups: Group[]): Group[] {
  return getEffectiveGroupsForGroupIds(getUserDirectGroupIds(user), allGroups);
}

export function getUserEffectiveRole(user: User | null | undefined, allGroups: Group[]): UserRole {
  if (!user) return 'NO_ACCESS';
  if (user.isRoot === true) return 'SUPER_ADMIN';

  if (allGroups.length === 0 && user.role) {
    return user.role;
  }

  const effectiveGroups = getUserEffectiveGroups(user, allGroups);
  if (effectiveGroups.length === 0) {
    return user.role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'NO_ACCESS';
  }

  let highestRole: UserRole = 'NO_ACCESS';
  let maxPriority = -1;

  for (const group of effectiveGroups) {
    const r = group.role || 'NO_ACCESS';
    const prio = ROLE_PRIORITY[r] !== undefined ? ROLE_PRIORITY[r] : 0;
    if (prio > maxPriority) {
      maxPriority = prio;
      highestRole = r;
    }
  }

  return highestRole === 'NO_ACCESS' && user.role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : highestRole;
}

/**
 * Strictly per-group category access resolver:
 * - Access level is bounded strictly by group.role (GROUP_MANAGER -> RW, GROUP_VIEWER -> RO).
 * - Walks ONLY up the category ancestor chain (parent -> grandparent) for descendant category inheritance.
 * - Does NOT recurse into child groups (child groups are evaluated independently in getUserEffectiveGroups)
 *   and does NOT cascade child category permissions upward to parent categories.
 */
export function getSingleGroupCategoryAccess(
  group: Group | null | undefined,
  categoryId: string,
  allCategories: MapCategory[]
): { access: CategoryAccess; inheritedFromCategoryName: string | null } {
  if (!group || !categoryId || group.role === 'NO_ACCESS') {
    return { access: 'NO_ACCESS', inheritedFromCategoryName: null };
  }
  if (group.role === 'SUPER_ADMIN' || group.role === 'ADMIN' || group.role === 'MAPS_ADMIN') {
    return { access: 'RW', inheritedFromCategoryName: null };
  }
  if (group.role === 'MAPS_OPERATOR') {
    return { access: 'RO', inheritedFromCategoryName: null };
  }

  const roleAccess: CategoryAccess =
    group.role === 'GROUP_MANAGER'
      ? 'RW'
      : group.role === 'GROUP_VIEWER'
      ? 'RO'
      : 'NO_ACCESS';

  if (roleAccess === 'NO_ACCESS') {
    return { access: 'NO_ACCESS', inheritedFromCategoryName: null };
  }

  let currCatId: string | null = categoryId;
  const visited = new Set<string>();

  while (currCatId && !visited.has(currCatId)) {
    visited.add(currCatId);
    const cat = allCategories.find(c => c.id === currCatId);
    if (
      group.categoryPermissions &&
      group.categoryPermissions[currCatId] !== undefined &&
      group.categoryPermissions[currCatId] !== 'NO_ACCESS'
    ) {
      return {
        access: roleAccess,
        inheritedFromCategoryName: currCatId === categoryId ? null : (cat?.name || null),
      };
    }
    currCatId = cat?.parentId || null;
  }

  return { access: 'NO_ACCESS', inheritedFromCategoryName: null };
}

export function getEffectiveCategoryAccessDetail(
  user: User | null | undefined,
  categoryId: string,
  allGroups: Group[],
  allCategories: MapCategory[]
): EffectiveCategoryAccessDetail {
  if (!user || !categoryId) {
    return {
      access: 'NO_ACCESS',
      sourceGroupId: null,
      sourceGroupName: '',
      inheritedFromCategoryName: null,
    };
  }

  const role = getUserEffectiveRole(user, allGroups);
  const effectiveGroups = getUserEffectiveGroups(user, allGroups);

  if (role === 'SUPER_ADMIN' || role === 'ADMIN' || role === 'MAPS_ADMIN') {
    const matchedGlobalGroup = effectiveGroups.find(g => g.role === role);
    return {
      access: 'RW',
      sourceGroupId: matchedGlobalGroup?.id || null,
      sourceGroupName: matchedGlobalGroup?.name || role,
      inheritedFromCategoryName: null,
    };
  }

  if (role === 'MAPS_OPERATOR') {
    const matchedOpGroup = effectiveGroups.find(g => g.role === 'MAPS_OPERATOR');
    return {
      access: 'RO',
      sourceGroupId: matchedOpGroup?.id || null,
      sourceGroupName: matchedOpGroup?.name || role,
      inheritedFromCategoryName: null,
    };
  }

  if (role === 'NO_ACCESS' || categoryId === 'uncategorized') {
    return {
      access: 'NO_ACCESS',
      sourceGroupId: null,
      sourceGroupName: '',
      inheritedFromCategoryName: null,
    };
  }

  let best: EffectiveCategoryAccessDetail = {
    access: 'NO_ACCESS',
    sourceGroupId: null,
    sourceGroupName: '',
    inheritedFromCategoryName: null,
  };

  for (const group of effectiveGroups) {
    const res = getSingleGroupCategoryAccess(group, categoryId, allCategories);
    if (res.access === 'NO_ACCESS') continue;

    if (res.access === 'RW') {
      const shouldReplace =
        best.access !== 'RW' ||
        (best.inheritedFromCategoryName !== null && res.inheritedFromCategoryName === null);
      if (shouldReplace) {
        best = {
          access: 'RW',
          sourceGroupId: group.id,
          sourceGroupName: group.name,
          inheritedFromCategoryName: res.inheritedFromCategoryName,
        };
      }
    } else if (res.access === 'RO' && best.access !== 'RW') {
      const shouldReplace =
        best.access !== 'RO' ||
        (best.inheritedFromCategoryName !== null && res.inheritedFromCategoryName === null);
      if (shouldReplace) {
        best = {
          access: 'RO',
          sourceGroupId: group.id,
          sourceGroupName: group.name,
          inheritedFromCategoryName: res.inheritedFromCategoryName,
        };
      }
    }
  }

  return best;
}

export function getEffectiveCategoryAccess(
  user: User | null | undefined,
  categoryId: string,
  allGroups: Group[],
  allCategories: MapCategory[]
): CategoryAccess {
  return getEffectiveCategoryAccessDetail(user, categoryId, allGroups, allCategories).access;
}

export function getEffectiveMapAccess(
  user: User | null | undefined,
  map: Pick<NetworkMap, 'categoryId'> | null | undefined,
  allGroups: Group[],
  allCategories: MapCategory[]
): CategoryAccess {
  if (!user || !map) return 'NO_ACCESS';
  const role = getUserEffectiveRole(user, allGroups);
  if (role === 'NO_ACCESS') return 'NO_ACCESS';
  if (role === 'SUPER_ADMIN' || role === 'ADMIN' || role === 'MAPS_ADMIN') return 'RW';
  if (role === 'MAPS_OPERATOR') return 'RO';

  if (!map.categoryId || map.categoryId === '' || map.categoryId === 'uncategorized') {
    return 'NO_ACCESS';
  }

  return getEffectiveCategoryAccess(user, map.categoryId, allGroups, allCategories);
}

export function getEffectiveCategoryAccessSummaryForGroups(
  directGroupIds: string[],
  isRoot: boolean,
  allGroups: Group[],
  allCategories: MapCategory[]
): EffectiveCategoryAccessEntry[] {
  const virtualUser: User = {
    id: '__preview__',
    username: '__preview__',
    name: '',
    role: isRoot ? 'SUPER_ADMIN' : 'NO_ACCESS',
    groupId: directGroupIds[0] || null,
    groupIds: directGroupIds,
    language: 'UA',
    theme: 'dark',
    passwordChangeForbidden: false,
    isRoot,
  };

  // Order categories hierarchically (roots -> children) matching tree order
  const orderedCats: MapCategory[] = [];
  const added = new Set<string>();

  function visit(cat: MapCategory) {
    if (added.has(cat.id)) return;
    added.add(cat.id);
    orderedCats.push(cat);
    for (const child of allCategories) {
      if (child.parentId === cat.id) visit(child);
    }
  }

  for (const cat of allCategories) {
    if (!cat.parentId || !allCategories.some(p => p.id === cat.parentId)) {
      visit(cat);
    }
  }
  for (const cat of allCategories) {
    visit(cat);
  }

  const entries: EffectiveCategoryAccessEntry[] = [];
  for (const cat of orderedCats) {
    const detail = getEffectiveCategoryAccessDetail(virtualUser, cat.id, allGroups, allCategories);
    if (detail.access === 'RW' || detail.access === 'RO') {
      entries.push({
        categoryId: cat.id,
        categoryName: cat.name,
        access: detail.access,
        sourceGroupId: detail.sourceGroupId,
        sourceGroupName: detail.sourceGroupName,
        inheritedFromCategoryName: detail.inheritedFromCategoryName,
      });
    }
  }

  return entries;
}

/**
 * Returns the group IDs a user is allowed to manage for user administration:
 * - SUPER_ADMIN / ADMIN -> null (unrestricted)
 * - GROUP_MANAGER -> strictly their own GROUP_MANAGER group(s) and their descendant child groups
 *   (with role priority <= GROUP_MANAGER)
 */
export function getManagedGroupIds(user: User | null | undefined, allGroups: Group[]): string[] | null {
  if (!user) return [];
  const role = getUserEffectiveRole(user, allGroups);
  if (role === 'SUPER_ADMIN' || role === 'ADMIN') {
    return null;
  }

  const effectiveGroups = getUserEffectiveGroups(user, allGroups);
  const managerSeeds = effectiveGroups.filter(g => g.role === 'GROUP_MANAGER');
  if (managerSeeds.length === 0) return [];

  const managed = new Set<string>();
  function collectChildren(gId: string) {
    const grp = allGroups.find(g => g.id === gId);
    if (!grp || managed.has(gId)) return;
    const prio = ROLE_PRIORITY[grp.role || 'NO_ACCESS'] || 0;
    if (prio > ROLE_PRIORITY['GROUP_MANAGER']) return;
    managed.add(gId);
    for (const child of allGroups) {
      if (child.parentId === gId) {
        collectChildren(child.id);
      }
    }
  }

  for (const seed of managerSeeds) {
    collectChildren(seed.id);
  }
  return Array.from(managed);
}
