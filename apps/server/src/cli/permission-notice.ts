const PERMISSION_NOTICE = "permission flags do nothing; every run is Full access.\n";

export function permissionNotice(ignored: true | undefined): string {
  return ignored === true ? PERMISSION_NOTICE : "";
}
