import {
  LayoutDashboard,
  Building2,
  ShieldCheck,
  FileCheck2,
  Wifi,
  ClipboardCheck,
  ClipboardList,
  History,
} from 'lucide-react';
import { ROUTES } from '../../constants/routes';

export const auditorNav = [
  { label: 'Dashboard', path: ROUTES.AUDITOR.DASHBOARD, icon: LayoutDashboard },
  { label: 'My Assigned Centre', path: ROUTES.AUDITOR.ASSIGNED_CENTRES, icon: Building2 },
  {
    key: 'online-audit',
    label: 'Online Audit',
    icon: ShieldCheck,
    children: [
      { label: 'Center form Checking', path: ROUTES.AUDITOR.ONLINE_FORM_CHECKING, icon: FileCheck2 },
      { label: 'IP Scanning', path: ROUTES.AUDITOR.ONLINE_IP_SCANNING, icon: Wifi },
    ],
  },
  {
    key: 'physical-audit',
    label: 'Physical Audit',
    icon: ClipboardCheck,
    children: [
      { label: 'IP Scanning', path: ROUTES.AUDITOR.PHYSICAL_IP_SCANNING, icon: Wifi },
      { label: 'Physical Audit Form', path: ROUTES.AUDITOR.PHYSICAL_AUDIT_FORM, icon: ClipboardList },
    ],
  },
  { label: 'Center Rework History', path: ROUTES.AUDITOR.REWORK_HISTORY, icon: History },
];

export default auditorNav;
