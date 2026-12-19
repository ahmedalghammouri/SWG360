'use client';

/** People: employees with their skills, teams and training; teams; skills; shifts; cost centres. */
import { Award, CalendarClock, Landmark, UserCog, UsersRound } from 'lucide-react';

import { useAuthStore } from '@/store/auth-store';
import { ENUMS } from '@/lib/registry';
import { humanize } from '@/lib/swg';
import { Manage } from '@/components/swg/manage';
import { AdminGuard, TabBar, useUrlTab } from '@/components/swg/admin';

const TABS = ['employees', 'teams', 'skills', 'shifts', 'costs'] as const;

const DEPARTMENTS = (ENUMS.Department ?? []).map((d) => ({ value: d, label: humanize(d) }));
const LANGUAGES = [{ value: 'ar', label: 'Arabic' }, { value: 'en', label: 'English' }];

export default function AdminPeoplePage() {
  const [tab, setTab] = useUrlTab(TABS, 'employees');
  const seeCost = useAuthStore((s) => s.hasPermission)('workforce:cost');
  return (
    <AdminGuard need={['workforce:read']}>
      <div className="space-y-4">
        <TabBar value={tab} onChange={setTab} tabs={[
          { key: 'employees', label: 'Employees', icon: UserCog },
          { key: 'teams', label: 'Teams', icon: UsersRound },
          { key: 'skills', label: 'Skills', icon: Award },
          { key: 'shifts', label: 'Shifts', icon: CalendarClock },
          { key: 'costs', label: 'Cost centres', icon: Landmark },
        ]} />
        {tab === 'employees' && (
          <Manage
            resource="employees" title="Employees" icon={UserCog} noun="employee"
            hint="Everyone whose work is booked: operators, technicians, inspectors, leaders. Open an employee to record skills, team and training. A sign-in is given under Users."
            columns={['employeeNo', 'name', 'jobTitle', 'department', 'employmentType', 'supervisorId', 'userId', 'isActive']}
            fields={['employeeNo', 'name', 'nameAr', 'jobTitle', 'department', 'employmentType', 'badgeNo', 'supervisorId', 'costCenterId', 'shiftPatternId', ...(seeCost ? ['hourlyCost'] : []), 'hiredAt', 'language', 'isActive']}
            labels={{ employeeNo: 'Employee number', badgeNo: 'Badge number', supervisorId: 'Reports to', costCenterId: 'Cost centre', shiftPatternId: 'Shift', userId: 'Sign-in', hourlyCost: 'Hourly cost (SAR)', hiredAt: 'Joined on', language: 'Language on the tablet', isActive: 'Working here' }}
            hints={{ hourlyCost: 'Used for labour costing. Only roles that may see costs see this field.', department: 'Work in a bay is offered to the people of its department.', badgeNo: 'The number on the badge the employee scans.', shiftPatternId: 'Empty: the day shift (the copper shift for the copper shop). The schedule counts qualified people per shift.' }}
            choices={{ department: DEPARTMENTS, language: LANGUAGES }}
            filters={['employmentType', 'isActive']}
            children={[
              {
                title: 'Skills', resource: 'employee-skills', parentField: 'employeeId', noun: 'skill',
                hint: 'A routing step asks for a skill and a level. Only people who hold it are offered the step.',
                columns: ['skillId', 'level', 'certifiedAt', 'validUntil', 'certificateRef'],
                fields: ['skillId', 'level', 'certifiedAt', 'validUntil', 'certificateRef'],
                labels: { skillId: 'Skill', level: 'Level (1 to 4)', certifiedAt: 'Certified on', validUntil: 'Valid until', certificateRef: 'Certificate number' },
              },
              {
                title: 'Teams', resource: 'team-members', parentField: 'employeeId', noun: 'team membership',
                columns: ['teamId', 'fromDate', 'toDate'], fields: ['teamId', 'fromDate', 'toDate'],
                labels: { teamId: 'Team', fromDate: 'From', toDate: 'Until' },
              },
              {
                title: 'Training', resource: 'training-records', parentField: 'employeeId', noun: 'training record',
                columns: ['course', 'provider', 'completedAt', 'validUntil', 'certificateNo'], fields: ['course', 'provider', 'completedAt', 'validUntil', 'certificateNo'],
                labels: { completedAt: 'Completed on', validUntil: 'Valid until', certificateNo: 'Certificate number' },
              },
            ]}
          />
        )}
        {tab === 'teams' && (
          <Manage
            resource="teams" title="Teams" icon={UsersRound} noun="team"
            hint="Crews that work together in a bay, each with a leader. Open a team to manage its members."
            columns={['code', 'name', 'areaId', 'leaderId', 'isActive']} fields={['code', 'name', 'areaId', 'leaderId', 'isActive']}
            labels={{ areaId: 'Bay', leaderId: 'Leader', isActive: 'In use' }}
            children={[{
              title: 'Members', resource: 'team-members', parentField: 'teamId', noun: 'member',
              columns: ['employeeId', 'fromDate', 'toDate'], fields: ['employeeId', 'fromDate', 'toDate'],
              labels: { employeeId: 'Employee', fromDate: 'From', toDate: 'Until' },
            }]}
          />
        )}
        {tab === 'skills' && (
          <Manage
            resource="skills" title="Skills" icon={Award} noun="skill"
            hint="What a person must be able to do for a routing step: wiring, busbar fitting, torque, high-voltage testing. Levels run from 1 (learning) to the highest level."
            columns={['code', 'name', 'maxLevel', 'requiresCertificate', 'validityMonths']}
            fields={['code', 'name', 'nameAr', 'maxLevel', 'requiresCertificate', 'validityMonths', 'description']}
            labels={{ maxLevel: 'Highest level', requiresCertificate: 'Needs a certificate', validityMonths: 'Certificate valid for (months)' }}
          />
        )}
        {tab === 'shifts' && (
          <Manage
            resource="shift-patterns" title="Shifts" icon={CalendarClock} noun="shift"
            hint="The shifts the plant works. The schedule plans with the day shift (code DAY), the copper shift (CU-1), and every other shift marked in the schedule; change the day shift's hours under Plant."
            columns={['code', 'name', 'startTime', 'endTime', 'breakMinutes', 'workDays', 'inSchedule', 'department', 'isActive']}
            fields={['code', 'name', 'startTime', 'endTime', 'breakMinutes', 'workDays', 'inSchedule', 'department', 'isActive']}
            labels={{ startTime: 'Starts', endTime: 'Ends', breakMinutes: 'Break (minutes)', workDays: 'Working days', inSchedule: 'In the schedule', department: 'For department', isActive: 'In use' }}
            hints={{ workDays: 'Days separated by commas, for example SUN,MON,TUE,WED,THU', inSchedule: 'A second or night shift the schedule plans with, besides the day shift', department: 'Empty: every department but the copper shop' }}
          />
        )}
        {tab === 'costs' && (
          <Manage
            resource="cost-centers" title="Cost centres" icon={Landmark} noun="cost centre"
            hint="Where labour hours are charged."
            columns={['code', 'name', 'oracleId']} fields={['code', 'name', 'oracleId']} labels={{ oracleId: 'ERP reference' }}
          />
        )}
      </div>
    </AdminGuard>
  );
}
