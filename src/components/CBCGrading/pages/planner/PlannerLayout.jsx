import React from 'react';
import CalendarView from './CalendarView';
import SchemesOfWork from './SchemesOfWork';
import TimetablePage from '../TimetablePage';

const PlannerLayout = ({ currentPage, onNavigate }) => {
    const renderContent = () => {
        switch (currentPage) {
            case 'planner-calendar':
                return <CalendarView />;
            case 'planner-schemes':
                return <SchemesOfWork onNavigate={onNavigate} />;
            case 'planner-timetable':
                return <TimetablePage />;
            default:
                return <TimetablePage />;
        }
    };

    return (
        <div className="flex h-full flex-col">
            {/* No padding here — the app shell already owns the page gutter. */}
            <div className="flex-1 overflow-hidden bg-[var(--app-page-bg)]">
                {renderContent()}
            </div>
        </div>
    );
};

export default PlannerLayout;
