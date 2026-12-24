"""Idempotently seed the 8 verified official TCET Placement & Internship notices into the live database.

Every notice preserves 100% verbatim wording from the institutional DOCX sources, configures
single-role vs multi-role tabular formatting cleanly for Notice Management previews, creates
initial v1 snapshots & audit logs, and synchronizes all records into Notice Data Management.

Usage:
    python manage.py seed_official_notices
    python manage.py seed_official_notices --update
    python manage.py seed_official_notices --user-email staff@tcetmumbai.in --dry-run
"""

import json
import re
from datetime import date
from typing import Any, Dict, List, Optional

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand
from django.db import transaction

from placements.models import Company, Notice
from placements.notice_service import publish_notice_service
from placements.registry_sync import sync_notice_to_register

User = get_user_model()

COMPACT_SPACING = {
    "preset": "compact",
    "fieldGapPx": 4,
    "lineHeight": 1.28,
    "signatureGapLines": 1,
}

STANDARD_SPACING = {
    "preset": "standard",
    "fieldGapPx": 7,
    "lineHeight": 1.42,
    "signatureGapLines": 2,
}


def _norm_sr(sr: str) -> str:
    return re.sub(r"\s+", " ", (sr or "").strip()).lower()


def _flatten_role_skills(roles: List[Dict[str, Any]]) -> str:
    seen = set()
    ordered: List[str] = []
    for role in roles:
        raw = str(role.get("skills") or "")
        for line in raw.splitlines():
            clean = re.sub(r"^\s*(?:[•\-*]|\d+[.)])\s*", "", line).strip()
            if not clean:
                continue
            key = clean.lower()
            if key not in seen:
                seen.add(key)
                ordered.append(clean)
    return ", ".join(ordered)


OFFICIAL_NOTICES: List[Dict[str, Any]] = [
    # ------------------------------------------------------------------
    # 1. KIME Careers LLP (Placement — Single Role / Normal Numbered Form)
    # ------------------------------------------------------------------
    {
        "notice_type": "Placement",
        "sr_no": "TCET/T&P/PMT 457 of 2026",
        "date": date(2026, 12, 5),
        "deadline": date(2026, 12, 7),
        "deadline_text": "All the eligible and interested students are required to register their names online by till 07.12.2026 by 09.00 am",
        "batch": "2027",
        "to": "All concerned students of the 2027 batch",
        "subject": "Registrations for Placement Linked Internship (PLI) Cum Placement Drive by KIME Careers LLP",
        "programme_type": "PLI",
        "company_name": "KIME Careers LLP",
        "company_website": "https://www.kimeedu.co.in",
        "college_registration_link": "https://forms.gle/DZFENNhtkPz9bDFX7",
        "intro": "It is for the information of 2027 batch students that KIME Careers LLP is planning to conduct a Placement Drive for TCET students.",
        "eligibility_criteria": "B.E / B. Tech (All Branch)",
        "location": "Mumbai / Pune",
        "walk_in_interview": "",
        "note": "",
        "from_field": "(Dr. Zahir Aalam)",
        "from_designation": "Dean (TP&IL)",
        "role_table_layout": "horizontal",
        "layout_spacing": COMPACT_SPACING,
        "placement_roles": [
            {
                "id": "seed-kime-role-1",
                "designation": "Executive – Business Development (Admissions & Counselling)",
                "offer_type": "Regular",
                "job_profile": "",
                "job_description": "",
                "roles_responsibilities": (
                    "• Connect with prospective students through inbound and outbound calls, messages, and online platforms.\n"
                    "• Counsel students about available university programs, eligibility criteria, and career outcomes.\n"
                    "• Guide students throughout the entire admission process — from enquiry to enrollment.\n"
                    "• Maintain strong product knowledge of partnered university courses and admission policies.\n"
                    "• Coordinate with university partners to ensure smooth processing of student applications and documentation.\n"
                    "• Achieve weekly and monthly admission targets set by the management.\n"
                    "• Maintain accurate records of leads, interactions, and conversions using CRM or Excel trackers.\n"
                    "• Provide feedback and market insights to improve marketing and counselling strategies."
                ),
                "skills": (
                    "• Excellent communication and interpersonal skills.\n"
                    "• Passion for sales, marketing, and business development.\n"
                    "• Comfortable with tools like Zoom, MS Office, CRM systems, etc.\n"
                    "• Target-driven with strong follow-up and negotiation skills.\n"
                    "• Ability to work independently and collaboratively.\n"
                    "• Willingness to travel for events, if required.\n"
                    "• Strong growth mindset and eagerness to learn.\n"
                    "• Ability to build rapport with students and parents.\n"
                    "• Ability to work in a dynamic, fast-paced environment."
                ),
                "eligibility_criteria": "",
                "location": "Mumbai / Pune",
                "internship_duration": "6 Month",
                "stipend": "INR 10,000 Per Month",
                "compensation": (
                    "Qualification: Graduates | Place of Posting: Mumbai / Pune\n"
                    "Total Gross Salary: Mumbai 35000.00 PM / 420000.00 PA | Pune 30000.00 PM / 360000.00 PA\n"
                    "Employer PF: Mumbai 1800.00 PM / 21600.00 PA | Pune 1800.00 PM / 21600.00 PA\n"
                    "Insurance: Mumbai 310.00 PM / 3720.00 PA | Pune 310.00 PM / 3720.00 PA\n"
                    "Part of CTC: Mumbai 2110.00 PM / 25320.00 PA | Pune 2110.00 PM / 25320.00 PA\n"
                    "Cost to Company (fixed): Mumbai 37110.00 PM / 445320.00 PA | Pune 32110.00 PM / 385320.00 PA\n"
                    "Performance-Cum-Continuity Bonus*: Mumbai - PM / 90000.00 PA | Pune - PM / 90000.00 PA\n"
                    "Performance Incentive (Payable based on achievement of monthly targets): Mumbai 12000.00 PM / 144000.00 PA | Pune 12000.00 PM / 144000.00 PA\n"
                    "Total Variable Pay: Mumbai 12000.00 PM / 234000.00 PA | Pune 12000.00 PM / 234000.00 PA\n"
                    "Total Cost to Company: Mumbai 49110.00 PM / 679320.00 PA | Pune 44110.00 PM / 619320.00 PA"
                ),
                "additional_requirements": "",
            }
        ],
        "table_data": [
            {
                "type": "PLI",
                "position": "Executive – Business Development (Admissions & Counselling)",
                "salary": "6.19 - 6.79 LPA",
            }
        ],
    },
    # ------------------------------------------------------------------
    # 2. Jerai Fitness Limited (Placement — 6 Roles / Tabular Format)
    # ------------------------------------------------------------------
    {
        "notice_type": "Placement",
        "sr_no": "TCET/T&P/PMT 70 of 2026",
        "date": date(2026, 3, 11),
        "deadline": date(2026, 3, 13),
        "deadline_text": "All the eligible and interested students are required to register their names online by till 13.03.2026 by 11.00 am",
        "batch": "2027",
        "to": "All concerned students of the 2027 batch",
        "subject": "Registrations for Apprenticeship Embedded Degree Program (AEDP) Cum Placement Drive by Jerai Fitness Limited",
        "programme_type": "AEDP",
        "company_name": "Jerai Fitness Limited",
        "company_website": "http://www.jeraifitness.com/",
        "college_registration_link": "https://forms.gle/xHFnCqr7RCHPioWdA",
        "intro": "It is for information of 2027 batch that Jerai Fitness Limited is planning to conducting a AEDP cum Placement Drive for TCET students.",
        "eligibility_criteria": "B. E / B. Tech (E&TC / E&CS / MECH / MME)",
        "location": "Mumbai, India",
        "walk_in_interview": "",
        "note": (
            "1. Pickup & Drop: This facility will be available to those who are staying around 30 to 35 kms from the factory. This facility will be available from Vasai Railway Station.\n"
            "2. Accommodation: Accommodation for out station candidates shall be provided to the selected candidates near to the factory location, it will be on room sharing basis."
        ),
        "from_field": "(Dr. Zahir Aalam)",
        "from_designation": "Dean (TP&IL)",
        "role_table_layout": "vertical",
        "layout_spacing": COMPACT_SPACING,
        "placement_roles": [
            {
                "id": "seed-jerai-role-1",
                "designation": "Production Trainee",
                "offer_type": "AEDP",
                "job_profile": "",
                "job_description": "",
                "roles_responsibilities": "",
                "skills": (
                    "• Managing the production process, including scheduling, inventory management, and quality control\n"
                    "• Ensuring that all production targets are met within the given timeline\n"
                    "• Implementing and improving production processes to increase efficiency and reduce costs\n"
                    "• Managing and developing a team of production staff"
                ),
                "eligibility_criteria": "",
                "location": "",
                "internship_duration": "",
                "stipend": "INR 10,000 – 15,000 per month during the Apprenticeship.",
                "compensation": "Full-Time Opportunity: INR 35,000 per month after successful completion of the Apprenticeship.",
                "additional_requirements": "",
            },
            {
                "id": "seed-jerai-role-2",
                "designation": "Quality Control Trainee",
                "offer_type": "AEDP",
                "job_profile": "",
                "job_description": "",
                "roles_responsibilities": "",
                "skills": (
                    "• In-depth knowledge of manufacturing and production technologies, as well as quality assurance and control procedures.\n"
                    "• Excellent analytical skills and be able to evaluate complex data to identify trends, patterns, and areas of improvement.\n"
                    "• Able to identify defects, inconsistencies, and deviations from quality standards, and take appropriate corrective actions.\n"
                    "• Excellent communication skills, both written and verbal, to communicate with employees, customers, and other stakeholders.\n"
                    "• Able to lead by example, delegate tasks effectively, and develop and implement strategies to improve quality."
                ),
                "eligibility_criteria": "",
                "location": "",
                "internship_duration": "",
                "stipend": "INR 10,000 – 15,000 per month during the Apprenticeship.",
                "compensation": "Full-Time Opportunity: INR 35,000 per month after successful completion of the Apprenticeship.",
                "additional_requirements": "",
            },
            {
                "id": "seed-jerai-role-3",
                "designation": "Powder Coating / Paint Shop Trainee/ Executive/ Manager",
                "offer_type": "AEDP",
                "job_profile": "",
                "job_description": "",
                "roles_responsibilities": "",
                "skills": (
                    "• Conducting tests on the powder-coated products, analyzing data, and working with the production team to improve the quality of our products.\n"
                    "• Maintaining accurate records of quality control data, communicating with customers about quality issues, and developing and implementing new quality control procedures."
                ),
                "eligibility_criteria": "",
                "location": "",
                "internship_duration": "",
                "stipend": "INR 10,000 – 15,000 per month during the Apprenticeship.",
                "compensation": "Full-Time Opportunity: INR 35,000 per month after successful completion of the Apprenticeship.",
                "additional_requirements": "",
            },
            {
                "id": "seed-jerai-role-4",
                "designation": "Assembly Department Trainee/ Executive/ Manager",
                "offer_type": "AEDP",
                "job_profile": "",
                "job_description": "",
                "roles_responsibilities": "",
                "skills": (
                    "• Overseeing the assembly process and seeking for improvements where applicable.\n"
                    "• CAD Knowledge.\n"
                    "• Identifies problems and takes appropriate corrective action.\n"
                    "• Designing Systems and components that meet needs and requirements.\n"
                    "• Perform a full lifecycle product development.\n"
                    "• Prior experience in Fitness Equipment service would be advantageous."
                ),
                "eligibility_criteria": "",
                "location": "",
                "internship_duration": "",
                "stipend": "INR 10,000 – 15,000 per month during the Apprenticeship.",
                "compensation": "Full-Time Opportunity: INR 35,000 per month after successful completion of the Apprenticeship.",
                "additional_requirements": "",
            },
            {
                "id": "seed-jerai-role-5",
                "designation": "Service Engineers",
                "offer_type": "AEDP",
                "job_profile": "",
                "job_description": "",
                "roles_responsibilities": "",
                "skills": (
                    "• Strong technical background with expertise in repairing electronics PCBs, relevant technologies, systems, or equipment to optimize the time properly.\n"
                    "• Leading and managing a technical team.\n"
                    "• Commitment to delivering excellent customer service.\n"
                    "• Excellent problem-solving skills and the ability to think critically under pressure.\n"
                    "• Providing onsite service and support of fitness equipment to customers.\n"
                    "• Overseeing the assembly process and seeking for improvements where applicable.\n"
                    "• Manages service reports in a timely and effective manner.\n"
                    "• Identifies problems and takes appropriate corrective action.\n"
                    "• Prepares service reports for each service, necessary documentation and updates in the system.\n"
                    "• Effective communication skills, both written and verbal."
                ),
                "eligibility_criteria": "",
                "location": "",
                "internship_duration": "",
                "stipend": "INR 10,000 – 15,000 per month during the Apprenticeship.",
                "compensation": "Full-Time Opportunity: INR 35,000 per month after successful completion of the Apprenticeship.",
                "additional_requirements": "",
            },
            {
                "id": "seed-jerai-role-6",
                "designation": "2D / 3D / Solid Works Designers Trainee/ Executive/ Manager",
                "offer_type": "AEDP",
                "job_profile": "",
                "job_description": "",
                "roles_responsibilities": "",
                "skills": (
                    "• Use computer-aided design (CAD) software to create drawings and plans\n"
                    "• Collaborate with architects and engineers on projects\n"
                    "• Determine the proper size and materials for products\n"
                    "• Add details to architectural plans\n"
                    "• Strong collaborative and interpersonal skills\n"
                    "• Expertise in time management and the ability to meet deadlines\n"
                    "• Ability to understand technical drawings and plans\n"
                    "• Advanced math and computer skills\n"
                    "• Creativity and artistic ability\n"
                    "• Keen attention to detail"
                ),
                "eligibility_criteria": "",
                "location": "",
                "internship_duration": "",
                "stipend": "INR 10,000 – 15,000 per month during the Apprenticeship.",
                "compensation": "Full-Time Opportunity: INR 35,000 per month after successful completion of the Apprenticeship.",
                "additional_requirements": "",
            },
        ],
        "table_data": [
            {"type": "AEDP", "position": "Production Trainee", "salary": "4.20 LPA"},
            {"type": "AEDP", "position": "Quality Control Trainee", "salary": "4.20 LPA"},
            {"type": "AEDP", "position": "Powder Coating / Paint Shop Trainee/ Executive/ Manager", "salary": "4.20 LPA"},
            {"type": "AEDP", "position": "Assembly Department Trainee/ Executive/ Manager", "salary": "4.20 LPA"},
            {"type": "AEDP", "position": "Service Engineers", "salary": "4.20 LPA"},
            {"type": "AEDP", "position": "2D / 3D / Solid Works Designers Trainee/ Executive/ Manager", "salary": "4.20 LPA"},
        ],
    },
    # ------------------------------------------------------------------
    # 3. LDS Infotech Pvt Ltd (Placement — Single Role / Normal Numbered Form)
    # ------------------------------------------------------------------
    {
        "notice_type": "Placement",
        "sr_no": "TCET/T&P/PMT 381 of 2025",
        "date": date(2025, 10, 15),
        "deadline": date(2025, 10, 17),
        "deadline_text": "All the eligible and interested students are required to register their names online by 17.10.2025 by 11.00 am",
        "batch": "2026",
        "to": "All concerned students of 2026 Batch",
        "subject": "Registrations for Placement Linked Internship (PLI) drive by LDS Infotech Pvt Ltd",
        "programme_type": "",
        "company_name": "LDS Infotech Pvt Ltd",
        "company_website": "https://www.ldsinfotech.com/",
        "college_registration_link": "https://forms.gle/sdxjmEfywMsiH5M76",
        "intro": "It is for the information of 2026 batch students that LDS infotech Pvt Ltd is planning to conduct a Placement linked internship (PLI) Drive for TCET Students.",
        "eligibility_criteria": "B. E / B.Tech (AI&DS / AI&ML / COMP / CSE / E&CS / E&TC / IOT / IT)",
        "location": "",
        "walk_in_interview": "",
        "note": "",
        "from_field": "(Dr. Zahir Aalam)",
        "from_designation": "Dean (TP&IL)",
        "role_table_layout": "horizontal",
        "layout_spacing": COMPACT_SPACING,
        "placement_roles": [
            {
                "id": "seed-lds-role-1",
                "designation": "Inside Sales Executive (B2B Sales)",
                "offer_type": "",
                "job_profile": "",
                "job_description": "It will be a Post internship offer, (10% retention bonus policy. This means that every month, 10% of the employee's salary will be retained by the company, and the total amount will be returned to the employee after the successful completion of one year.)",
                "roles_responsibilities": (
                    "• The ideal candidate will be able to lead discussions and foster relationships with customers. Individual will be required to monitor and track business commitments against plans/forecasts.\n"
                    "• Identify structure, negotiate and maintain relationship with customers in the region. Collaborate with internal stakeholders to drive business development and strategy decisions.\n"
                    "• Develop and maintain relationships with key external influencers and pitch for Microsoft, Security Solutions (Antivirus / Firewall), Adobe, Autodesk, Oracle range of product and pitch LDS range of products and services.\n"
                    "• Help organization formulate strategy, based on end-customer needs and the relevant ecosystem\n"
                    "• Preparing Techno-commercial proposals for Board of Directors and various decision-making bodies to propose scientific software to a particular client.\n"
                    "• Working under strict deadlines, monthly targets, etc. Promotion of new software products to the customers.\n"
                    "• Profile demands ability to grasp concepts like strategic planning, buying behavior, leadership qualities and organizational behavior and implement them as per the need."
                ),
                "skills": (
                    "• Should have good communication skills (both verbal and written)\n"
                    "• Should have good MS office skills mainly excel, word, power point etc"
                ),
                "eligibility_criteria": "",
                "location": "",
                "internship_duration": "6 Month",
                "stipend": "",
                "compensation": "15 k for 3 months and then 3.6 Lacs Per annum this will be fixed and apart of this there will be Incentives (Travelling Allowance (who visits client location) + Insurance + Company Sim card + gratuity (for someone who completes 5 years) these will be provided by the company as a complementary.",
                "additional_requirements": "",
            }
        ],
        "table_data": [
            {
                "type": "PLI",
                "position": "Inside Sales Executive (B2B Sales)",
                "salary": "3.6 LPA",
            }
        ],
    },
    # ------------------------------------------------------------------
    # 4. ARCON Techsolutions Pvt. Ltd. (Placement — 5 Roles / Tabular Format)
    # ------------------------------------------------------------------
    {
        "notice_type": "Placement",
        "sr_no": "TCET/T&P/PMT 329 of 2025",
        "date": date(2025, 9, 10),
        "deadline": date(2025, 9, 11),
        "deadline_text": "All the eligible and interested students are required to register their names online by till 11.09.2025 by 11. 00 am",
        "batch": "2026",
        "to": "All concerned students of the 2026 batch",
        "subject": "Registrations for Placement Linked Internship (PLI) Drive by ARCON Techsolutions Pvt. Ltd.",
        "programme_type": "",
        "company_name": "ARCON Techsolutions Pvt. Ltd.",
        "company_website": "http://www.arconnet.com/",
        "college_registration_link": "https://forms.gle/XAwPkCeD7DZcTdBw9",
        "intro": "It is for the information of 2026 batch students that ARCON Techsolutions Pvt. Ltd. is planning to conducting a Placement Linked Internship Drive for TCET students.",
        "eligibility_criteria": "B.E / B.Tech (AI&DS / AI&ML / COMP / CSE / IT / IOT)",
        "location": "",
        "walk_in_interview": "",
        "note": "",
        "from_field": "(Dr. Zahir Aalam)",
        "from_designation": "Dean (TP&IL)",
        "role_table_layout": "vertical",
        "layout_spacing": COMPACT_SPACING,
        "placement_roles": [
            {
                "id": "seed-arcon-role-1",
                "designation": "Quality Assurance",
                "offer_type": "PLI",
                "job_profile": "",
                "job_description": "There would be an 18-month lock in period from the date of joining.",
                "roles_responsibilities": (
                    "• Understand project requirements and create detailed, comprehensive, and well-structured test plans and test cases.\n"
                    "• Develop and maintain automated test scripts using tools like Selenium, TestNG, JUnit, or similar frameworks.\n"
                    "• Execute automated and manual test cases as required.\n"
                    "• Identify, record, and track bugs using tools like JIRA or Bugzilla.\n"
                    "• Collaborate with developers and other team members to understand features and technical implementation.\n"
                    "• Participate in design reviews and provide input on requirements, product design, and potential problems.\n"
                    "• Maintain documentation of test results and create reports to communicate findings."
                ),
                "skills": "• Familiarity with at least one programming/scripting language (Java,Python,JavaScript)",
                "eligibility_criteria": "",
                "location": "",
                "internship_duration": "6 Month",
                "stipend": "",
                "compensation": "INR 4.5 LPA",
                "additional_requirements": "",
            },
            {
                "id": "seed-arcon-role-2",
                "designation": "Implementation Engineer",
                "offer_type": "PLI",
                "job_profile": "",
                "job_description": "There would be an 18-month lock in period from the date of joining.",
                "roles_responsibilities": (
                    "• Implementation and Delivery:\n"
                    "• Providing technical and product expertise for deploying and integrating our Privilege Identity Mgmt. solution within a customer environment.\n"
                    "• This will involve deploying and configuring various components like application server, database server, etc.\n"
                    "• This will also involve understanding the infrastructure setup at customer organization in terms of firewalls, DMZ, Active Directory, User Identify Management, database servers etc.\n"
                    "• Will involve configuring ARCON solution to work seamlessly with the existing customer IT infrastructure.\n"
                    "• It may also involve training, handholding of end users, administrators and support staff from customer organization.\n"
                    "• Must able to support Pre-sales team for documentation, demos and POC."
                ),
                "skills": (
                    "• The candidate should have very good communication skills. He / she should be able to interface with the customers’ IT teams.\n"
                    "• The candidate should have a good understanding of IT N/W infrastructure, Multiple Server OS, and different databases."
                ),
                "eligibility_criteria": "",
                "location": "",
                "internship_duration": "6 Month",
                "stipend": "",
                "compensation": "INR 4.5 LPA",
                "additional_requirements": "",
            },
            {
                "id": "seed-arcon-role-3",
                "designation": "Devops Engineer",
                "offer_type": "PLI",
                "job_profile": "",
                "job_description": "There would be an 18-month lock in period from the date of joining.",
                "roles_responsibilities": (
                    "• Collaborate with the development and QA teams to ensure smooth deployment of applications.\n"
                    "• Monitor system performance and availability using tools like Prometheus, Grafana, or ELK stack.\n"
                    "• Write automation scripts using Bash, Python, or other scripting languages.\n"
                    "• Manage source control and versioning using Git and GitHub/GitLab.\n"
                    "• Support configuration management tools (e.g., Ansible, Puppet, or Chef).\n"
                    "• Work with containerization tools like Docker and orchestration platforms like Kubernetes.\n"
                    "• Assist in cloud infrastructure management (e.g., AWS, Azure, or GCP).\n"
                    "• Help troubleshoot issues in development, test, and production environments."
                ),
                "skills": "• Strong understanding of Linux/Unix systems and OS like Windows",
                "eligibility_criteria": "",
                "location": "",
                "internship_duration": "6 Month",
                "stipend": "",
                "compensation": "INR 4.5 LPA",
                "additional_requirements": "",
            },
            {
                "id": "seed-arcon-role-4",
                "designation": "Software Developer",
                "offer_type": "PLI",
                "job_profile": "",
                "job_description": "There would be an 18-month lock in period from the date of joining.",
                "roles_responsibilities": (
                    "• Design & Development of .Net applications\n"
                    "• Proficiency in one or more programming languages such as C#, Java, Python, JavaScript or C++\n"
                    "• Make modifications to existing applications\n"
                    "• Manage the team and assign tasks & keep the timeline\n"
                    "• Understand the algorithm, codes, flow and business behind all the existing applications\n"
                    "• Create and update database in SQL & other modern databases\n"
                    "• Generate APIs needed for different applications\n"
                    "• Understand the client requirements, meet them at their location for requirement gathering, project demos etc."
                ),
                "skills": (
                    "• Net C#, ASP.Net, Win Forms, SQL Server, and Web services\n"
                    "• Additional Skill Set: Windows Services, Security Domain, Requirement Gathering, Analysis, and Problem Solving"
                ),
                "eligibility_criteria": "",
                "location": "",
                "internship_duration": "6 Month",
                "stipend": "",
                "compensation": "INR 5.5 LPA",
                "additional_requirements": "",
            },
            {
                "id": "seed-arcon-role-5",
                "designation": "Security Analyst",
                "offer_type": "PLI",
                "job_profile": "",
                "job_description": "There would be an 18-month lock in period from the date of joining.",
                "roles_responsibilities": (
                    "• Find technical resolutions on issues or queries related to unknown or new scenarios\n"
                    "• Able to work & Knowledge of Windows Server\n"
                    "• Knowledge of IIS & Dot Net.\n"
                    "• Knowledge on basic linux commands\n"
                    "• Having Basic knowledge of SQL\n"
                    "• Knowledge of basic network fundamentals\n"
                    "• Meet cases resolution SLA”s\n"
                    "• Manage relationships with clients\n"
                    "• Work with cross-functional teams as and when required\n"
                    "• Keep up to date with all ARCON product modules and their enhancements\n"
                    "• Maintain excellent customer satisfaction level"
                ),
                "skills": (
                    "• Telephone etiquette\n"
                    "• Ability to balance multiple priorities\n"
                    "• Ability to handle difficult situations\n"
                    "• Excellent customer service orientation\n"
                    "• Strong analytical and problem-solving skills\n"
                    "• Excellent attitude and spirit of cooperation\n"
                    "• Detail-oriented; with strong interpersonal and communications skills"
                ),
                "eligibility_criteria": "",
                "location": "",
                "internship_duration": "6 Month",
                "stipend": "",
                "compensation": "INR 4.5 LPA",
                "additional_requirements": "",
            },
        ],
        "table_data": [
            {"type": "PLI", "position": "Quality Assurance", "salary": "INR 4.5 LPA"},
            {"type": "PLI", "position": "Implementation Engineer", "salary": "INR 4.5 LPA"},
            {"type": "PLI", "position": "Devops Engineer", "salary": "INR 4.5 LPA"},
            {"type": "PLI", "position": "Software Developer", "salary": "INR 5.5 LPA"},
            {"type": "PLI", "position": "Security Analyst", "salary": "INR 4.5 LPA"},
        ],
    },
    # ------------------------------------------------------------------
    # 5. EisnerAmper (India) (Placement — Single Role / Normal Numbered Form)
    # ------------------------------------------------------------------
    {
        "notice_type": "Placement",
        "sr_no": "TCET/T&P/PMT 266 of 2026",
        "date": date(2026, 8, 13),
        "deadline": date(2026, 8, 14),
        "deadline_text": "All the eligible and interested students are required to register their names online latest by 14.08.2026 by 10:00 AM.",
        "batch": "2026 / 2027",
        "to": "All concerned students of the 2026 / 2027 batch",
        "subject": "Registrations for PLI / AEDP Placement Drive by EisnerAmper (India)",
        "programme_type": "",
        "company_name": "EisnerAmper (India)",
        "company_website": "https://www.eisneramper.com/",
        "college_registration_link": "https://forms.gle/3yPLX3Houj3BBSVG6",
        "intro": "It is for the information of the 2026 / 2027 Batch students that EisnerAmper (India) is conducting a Placement Drive for TCET students. The company may offer positions under the Placement Linked Internship (PLI) / Apprenticeship Embedded Degree Program (AEDP)",
        "eligibility_criteria": "B. E / B. TECH (COMP/ IT/ E&TC/ E&CS/ IOT/ AI&DS/ AI&ML/ CSE)",
        "location": "Mumbai",
        "walk_in_interview": "",
        "note": "",
        "from_field": "(Dr. Zahir Aalam)",
        "from_designation": "Dean (TP&IL)",
        "role_table_layout": "horizontal",
        "layout_spacing": COMPACT_SPACING,
        "placement_roles": [
            {
                "id": "seed-eisner-role-1",
                "designation": "QA & Test Automation Trainee",
                "offer_type": "Regular",
                "job_profile": "",
                "job_description": "",
                "roles_responsibilities": (
                    "• Assist in designing, writing, and executing test cases for functional, regression, and integration testing.\n"
                    "• Support development of automated test scripts using Playwright (Python) for web and enterprise applications.\n"
                    "• Write and optimize SQL queries to validate data integrity across application databases and reports.\n"
                    "• Assist with API testing using tools such as Postman or REST-based frameworks to validate service-level integrations.\n"
                    "• Contribute to AI/GenAI-assisted QA workflows, including prompt-based test case generation and intelligent test data creation.\n"
                    "• Log, track, and retest defects in Azure DevOps; maintain test cases in the ADO Test Plans module.\n"
                    "• Participate in sprint ceremonies (daily standups, sprint reviews) and collaborate with cross-functional teams.\n"
                    "• Prepare test summary reports and contribute to QA metrics dashboards.\n"
                    "• Support UAT (User Acceptance Testing) coordination across business stakeholders."
                ),
                "skills": (
                    "• Currently pursuing a degree in Computer Science, Information Technology, or a related field.\n"
                    "• Working knowledge of Python – ability to read and write basic scripts.\n"
                    "• Familiarity with SQL – ability to write queries involving SELECT, JOINS, GROUP BY, and filters.\n"
                    "• Exposure to API concepts (REST, HTTP methods, request/response structure) is a plus.\n"
                    "• Basic understanding of software testing concepts – STLC, test case design, bug lifecycle.\n"
                    "• Strong analytical and problem-solving mindset with attention to detail.\n"
                    "• Good communication skills and ability to work effectively in a team environment.\n"
                    "• Hands-on experience or academic exposure to Playwright or Selenium WebDriver.\n"
                    "• Familiarity with GenAI tools (ChatGPT, Claude, GitHub Copilot) for productivity or testing.\n"
                    "• Exposure to any test management or CI/CD tool (Azure DevOps, Jira, GitHub Actions)."
                ),
                "eligibility_criteria": "",
                "location": "Mumbai",
                "internship_duration": "",
                "stipend": "INR 30,000 Per Month",
                "compensation": "",
                "additional_requirements": "",
            }
        ],
        "table_data": [
            {
                "type": "PLI / AEDP",
                "position": "QA & Test Automation Trainee",
                "salary": "INR 30,000 Per Month",
            }
        ],
    },
    # ------------------------------------------------------------------
    # 6. PracVerse (Placement — 3 Roles / Horizontal Tabular Format)
    # ------------------------------------------------------------------
    {
        "notice_type": "Placement",
        "sr_no": "TCET/T&P/PMT 470 of 2026",
        "date": date(2026, 12, 10),
        "deadline": date(2026, 12, 11),
        "deadline_text": "All the eligible and interested students are required to register their names online by till 11.12.2026 by 10.00 am",
        "batch": "2027 / 2028",
        "to": "All concerned students of the 2027 / 2028 batch",
        "subject": "Registrations for Placement Drive by PracVerse",
        "programme_type": "Regular",
        "company_name": "PracVerse",
        "company_website": "https://www.pracverse.com/",
        "college_registration_link": "https://forms.gle/e3AqZ2pmuLcu1diH9",
        "intro": "It is for the information of 2027 / 2028 batch students that PracVerse is planning to conduct a Placement Drive for TCET students.",
        "eligibility_criteria": "B.E / B.Tech (All Branch / AI&DS / AI&ML / COMP / CSE / E&CS / IOT / IT / E&TC)",
        "location": "Pan India",
        "walk_in_interview": "",
        "note": "",
        "from_field": "(Dr. Zahir Aalam)",
        "from_designation": "Dean (TP&IL)",
        "role_table_layout": "horizontal",
        "layout_spacing": COMPACT_SPACING,
        "placement_roles": [
            {
                "id": "seed-pracverse-role-1",
                "designation": "Sales & Marketing Intern",
                "batch": "2028",
                "offer_type": "",
                "job_profile": "",
                "job_description": "",
                "roles_responsibilities": (
                    "Week 1–2: Sales Phase\n"
                    "• Visit nearby schools in your area to introduce our drone-based education programs.\n"
                    "• Coordinate with school authorities to arrange workshops and live demonstrations.\n"
                    "• Represent PracVerse as a brand ambassador during on-ground school outreach.\n"
                    "Week 3–4: Marketing Phase\n"
                    "• Work remotely on assigned marketing activities.\n"
                    "• Support social media outreach and campaign promotion.\n"
                    "• Generate leads, follow up with prospective schools, and maintain outreach updates.\n"
                    "• Prepare reports on campaign activities and outcomes."
                ),
                "skills": "",
                "eligibility_criteria": "B.E / B.Tech (All Branch)",
                "location": "",
                "internship_duration": "1 Month",
                "stipend": "",
                "compensation": "NA",
                "mode": "Hybrid (On-ground + Remote)",
                "additional_requirements": "",
            },
            {
                "id": "seed-pracverse-role-2",
                "designation": "HR Intern",
                "batch": "2027",
                "offer_type": "",
                "job_profile": "",
                "job_description": "",
                "roles_responsibilities": (
                    "• Recruitment: Source candidates, screen resumes and shortlist suitable applicants.\n"
                    "• Interview Coordination: Schedule interviews, communicate with candidates and track selection status.\n"
                    "• College Outreach: Connect with college placement cells, share internship opportunities and coordinate registrations.\n"
                    "• HR Operations: Assist with on boarding, documentation and maintaining HR records.\n"
                    "• Team Coordination: Coordinate with interns, monitor task progress and maintain regular team communication."
                ),
                "skills": (
                    "• Good written and verbal communication skills.\n"
                    "• Basic knowledge of MS Excel and Google Sheets.\n"
                    "• Interest in Human Resources and Recruitment.\n"
                    "• Good organizational and coordination skills.\n"
                    "• Ability to manage multiple tasks and meet deadlines.\n"
                    "• Ownership, discipline, and willingness to learn."
                ),
                "eligibility_criteria": "B.E / B.Tech (All Branch) / Higher Studies + OJT / AEDP",
                "location": "",
                "internship_duration": "6 Month",
                "stipend": "INR 2,000 per month + Incentives",
                "compensation": "NA",
                "mode": "Part Time / Remote",
                "additional_requirements": "",
            },
            {
                "id": "seed-pracverse-role-3",
                "designation": "AI & Drone Instructor | Teaching + AI Projects - Intern",
                "batch": "2027 PLI Cum Placement",
                "offer_type": "",
                "job_profile": "",
                "job_description": "",
                "roles_responsibilities": (
                    "• Conduct hands on sessions on drones, coding, and STEM at partner schools.\n"
                    "• Teach students through interactive activities and practical demonstrations.\n"
                    "• Follow the prescribed curriculum and session plans.\n"
                    "• Support AI and drone initiatives, pilot programs, and field execution.\n"
                    "• Coordinate with the internal team for smooth program delivery."
                ),
                "skills": (
                    "• Students interested in AI, robotics, drones, coding, and emerging technologies.\n"
                    "• Candidates comfortable with teaching, public speaking, and interacting with school students."
                ),
                "eligibility_criteria": "B.E / B.Tech (AI&DS / AI&ML / COMP / CSE / E&CS / IOT / IT / E&TC)",
                "location": "",
                "internship_duration": "6 Months",
                "stipend": "INR 500 per hour, up to INR 1,000 per day.",
                "compensation": "INR 6 to 12 LPA, subject to role availability and selection",
                "mode": "On site",
                "additional_requirements": "",
            },
        ],
        "table_data": [
            {"type": "Internship", "position": "Sales & Marketing Intern", "salary": "NA"},
            {"type": "Part Time", "position": "HR Intern", "salary": "NA"},
            {"type": "PLI", "position": "AI & Drone Instructor | Teaching + AI Projects - Intern", "salary": "INR 6 to 12 LPA"},
        ],
    },
    # ------------------------------------------------------------------
    # 7. Rushabh Surendra Karnavat (Internship — Single Role)
    # ------------------------------------------------------------------
    {
        "notice_type": "Internship",
        "sr_no": "TCET/T&P/INT 60 of 2026",
        "date": date(2026, 11, 21),
        "deadline": date(2026, 11, 23),
        "deadline_time": "10:00",
        "batch": "2028",
        "batches": ["2028"],
        "eligible_branches": ["CIVIL"],
        "to": "All concerned students of the 2028 batch",
        "subject": "Registrations for Internship Drive by Rushabh Surendra Karnavat",
        "company_name": "Rushabh Surendra Karnavat",
        "company_website": "",
        "college_registration_link": "https://forms.gle/ihxRVUfZ5X6ar5em8",
        "intro": "It is for the information of 2028 batch students that Rushabh Surendra Karnavat is planning to conducting an Internship Drive for TCET Students.",
        "eligibility_criteria": "B.E (CIVIL)",
        "location": "",
        "duration": "1 month",
        "layout_spacing": COMPACT_SPACING,
        "roles_data": [
            {
                "designation": "Structural Auditor Intern",
                "eligible_branches": ["CIVIL"],
                "roles_responsibilities": (
                    "• Assist structural engineers during structural audit site inspections.\n"
                    "• Carry out visual inspection of RCC buildings, beams, columns, slabs, balconies, staircases and other structural elements.\n"
                    "• Identify and document cracks, spalling, corrosion, leakage, honeycombing, dampness, deflection and other structural distress.\n"
                    "• Take site measurements, photographs and prepare systematic inspection records.\n"
                    "• Assist in NDT activities, including:\n"
                    "  o Rebound Hammer Test\n"
                    "  o Ultrasonic Pulse Velocity (UPV) Test\n"
                    "  o Half-Cell Potential Test\n"
                    "  o Carbonation Test\n"
                    "  o Cover Meter / Rebar Detection\n"
                    "• Assist in preparation and recording of NDT test data.\n"
                    "• Understand structural drawings and correlate them with actual site conditions.\n"
                    "• Assist in preparation of structural audit reports, observation sheets and defect documentation."
                ),
                "skills": (
                    "• Basic understanding of RCC and structural engineering.\n"
                    "• Ability to read basic structural drawings.\n"
                    "• Good observation and documentation skills.\n"
                    "• Willingness to travel to project sites.\n"
                    "• Basic knowledge of AutoCAD is preferred.\n"
                    "• Knowledge of MS Excel and MS Word is preferred.\n"
                    "• Good communication skills and a professional attitude."
                ),
                "stipend": "Unpaid",
                "duration_value": "1",
                "duration_unit": "Month",
            }
        ],
        "table_data": [
            {"type": "Internship", "position": "Structural Auditor Intern", "salary": "Unpaid"}
        ],
    },
    # ------------------------------------------------------------------
    # 8. DP INFRA (Internship — Single Role)
    # ------------------------------------------------------------------
    {
        "notice_type": "Internship",
        "sr_no": "TCET/T&P/PMT 431 of 2026",
        "date": date(2026, 11, 26),
        "deadline": date(2026, 11, 28),
        "deadline_time": "10:00",
        "batch": "2028",
        "batches": ["2028"],
        "eligible_branches": ["CIVIL"],
        "to": "All concerned students of the 2028 Batch",
        "subject": "Registrations for Internship Drive by DP INFRA",
        "company_name": "DP INFRA",
        "company_website": "https://dpinfra.net/",
        "college_registration_link": "https://forms.gle/DzyRvh9DjZyDJmdZ9",
        "intro": "It is for information of 2028 batch students that DP Infra is conducting an Internship for TCET students.",
        "eligibility_criteria": "CIVIL",
        "location": "Mumbai/ Thane (Mira Bhayander Region)",
        "duration": "1 Months",
        "layout_spacing": COMPACT_SPACING,
        "roles_data": [
            {
                "designation": "Junior Site/Project Engineer",
                "eligible_branches": ["CIVIL"],
                "roles_responsibilities": "",
                "skills": (
                    "• Site Supervision: Oversee daily activities on repair and rehabilitation sites, ensuring work is performed according to specifications and safety standards.\n"
                    "• Quality Control: Conduct material quality checks and ensure correct implementation of repair methodologies (e.g., crack injection, plastering, waterproofing).\n"
                    "• Project Documentation: Maintain accurate site records, daily progress reports, and material consumption logs.\n"
                    "• Coordination: Assist in coordinating site logistics, managing labor teams, and liaising with sub-contractors and vendors.\n"
                    "• Reporting: Assist senior engineers in preparing weekly progress reports and budget tracking, utilizing Microsoft Excel for data management.\n"
                    "• Troubleshooting: Participate in site visits and initial assessments to understand structural issues and contribute to solution planning."
                ),
                "stipend": "Unpaid",
                "duration_value": "1",
                "duration_unit": "Month",
            }
        ],
        "table_data": [
            {"type": "Internship", "position": "Junior Site/Project Engineer", "salary": "Unpaid"}
        ],
    },
]


def _resolve_actor(user_email: Optional[str]) -> Optional[User]:
    if user_email:
        return User.objects.filter(email__iexact=user_email.strip()).first()
    return (
        User.objects.filter(role="staff").order_by("date_joined").first()
        or User.objects.filter(role="placement_officer").order_by("date_joined").first()
        or User.objects.filter(is_superuser=True).order_by("date_joined").first()
        or User.objects.order_by("date_joined").first()
    )


def _find_existing_notice(spec: Dict[str, Any]) -> Optional[Notice]:
    target_norm = _norm_sr(spec["sr_no"])
    candidates = Notice.objects.filter(notice_type=spec["notice_type"])
    for cand in candidates:
        if _norm_sr(cand.sr_no) == target_norm:
            return cand
    return candidates.filter(subject__iexact=spec["subject"]).first()


def _upsert_company(name: str, website: str) -> Company:
    company = Company.objects.filter(name__iexact=name.strip()).first()
    if not company:
        return Company.objects.create(
            name=name.strip(),
            website=(website or "")[:255],
            description="",
            aliases=[],
        )
    if website and not company.website:
        company.website = website[:255]
        company.save(update_fields=["website"])
    return company


def _build_notice_fields(spec: Dict[str, Any], company: Company) -> Dict[str, Any]:
    ntype = spec["notice_type"]
    table_data = spec["table_data"]

    if ntype == "Placement":
        roles_list = spec["placement_roles"]
        skill_required = _flatten_role_skills(roles_list)
        combined_resp = "\n\n".join(
            str(r.get("roles_responsibilities") or "").strip()
            for r in roles_list
            if str(r.get("roles_responsibilities") or "").strip()
        )
        custom_data = {
            "batch": spec["batch"],
            "batches": re.findall(r"\b(20\d{2})\b", spec["batch"]),
            "programme_type": spec.get("programme_type", ""),
            "company_name": spec["company_name"],
            "placement_roles": roles_list,
            "role_table_layout": spec.get("role_table_layout", "horizontal"),
            "layout_spacing": spec.get("layout_spacing", STANDARD_SPACING),
            "college_registration_link": spec["college_registration_link"],
            "deadline_text": spec.get("deadline_text", ""),
            "skills_list": [],
            "table_data": table_data,
            "roles_responsibilities": combined_resp,
        }
        return {
            "sr_no": spec["sr_no"],
            "date": spec["date"],
            "deadline": spec["deadline"],
            "batch": spec["batch"],
            "to": spec["to"],
            "subject": spec["subject"],
            "intro": spec["intro"],
            "about": "",
            "eligibility_criteria": spec["eligibility_criteria"],
            "roles": json.dumps(table_data, ensure_ascii=False),
            "skill_required": skill_required,
            "documents_to_carry": "",
            "walk_in_interview": spec.get("walk_in_interview", ""),
            "company_registration_link": spec["company_website"],
            "note": spec.get("note", ""),
            "from_field": spec.get("from_field", "(Dr. Zahir Aalam)"),
            "from_designation": spec.get("from_designation", "Dean (TP&IL)"),
            "location": spec.get("location", ""),
            "notice_type": "Placement",
            "company": company,
            "custom_data": custom_data,
        }

    # Internship Notice
    roles_data = spec["roles_data"]
    skill_required = _flatten_role_skills(roles_data)
    combined_resp = "\n\n".join(
        str(r.get("roles_responsibilities") or "").strip()
        for r in roles_data
        if str(r.get("roles_responsibilities") or "").strip()
    )
    custom_data = {
        "company_name": spec["company_name"],
        "batches": spec["batches"],
        "eligible_branches": spec["eligible_branches"],
        "deadline_time": spec.get("deadline_time", "10:00"),
        "college_registration_link": spec["college_registration_link"],
        "company_website": spec.get("company_website", ""),
        "duration": spec.get("duration", ""),
        "roles_data": roles_data,
        "layout_spacing": spec.get("layout_spacing", STANDARD_SPACING),
        "table_data": table_data,
        "roles_responsibilities": combined_resp,
    }
    return {
        "sr_no": spec["sr_no"],
        "date": spec["date"],
        "deadline": spec["deadline"],
        "batch": spec["batch"],
        "to": spec["to"],
        "subject": spec["subject"],
        "intro": spec["intro"],
        "about": "",
        "eligibility_criteria": spec["eligibility_criteria"],
        "roles": json.dumps(table_data, ensure_ascii=False),
        "skill_required": skill_required,
        "documents_to_carry": "",
        "walk_in_interview": "",
        "company_registration_link": spec.get("company_website", ""),
        "note": "",
        "from_field": "(Dr. Zahir Aalam)",
        "from_designation": "Dean (TP&IL)",
        "location": spec.get("location", ""),
        "notice_type": "Internship",
        "company": company,
        "custom_data": custom_data,
    }


def seed_official_notices(
    actor: Optional[User] = None,
    update_existing: bool = False,
) -> Dict[str, int]:
    """Seed all 8 verified official notices atomically and sync to registers.

    Returns summary counts: created, updated, skipped.
    """
    created_count = 0
    updated_count = 0
    skipped_count = 0

    with transaction.atomic():
        for spec in OFFICIAL_NOTICES:
            company = _upsert_company(spec["company_name"], spec.get("company_website", ""))
            fields = _build_notice_fields(spec, company)
            existing = _find_existing_notice(spec)

            if existing is None:
                notice = Notice.objects.create(
                    status="DRAFT",
                    created_by=actor,
                    updated_by=actor,
                    **fields,
                )
                publish_notice_service(
                    user=actor,
                    notice_id=notice.id,
                    ip_address="127.0.0.1",
                )
                created_count += 1
                continue

            if not update_existing:
                # Ensure register sync exists even if notice predated register system
                sync_notice_to_register(existing, event_type="MANUAL_RESYNC", user=actor)
                skipped_count += 1
                continue

            for attr, value in fields.items():
                setattr(existing, attr, value)
            if not existing.created_by and actor:
                existing.created_by = actor
            existing.updated_by = actor
            if existing.status == "DRAFT":
                existing.save()
                publish_notice_service(
                    user=actor,
                    notice_id=existing.id,
                    ip_address="127.0.0.1",
                )
            else:
                existing.save()
                sync_notice_to_register(existing, event_type="MANUAL_RESYNC", user=actor)
            updated_count += 1

    return {
        "created": created_count,
        "updated": updated_count,
        "skipped": skipped_count,
    }


class Command(BaseCommand):
    help = "Seed all 8 exact official TCET Placement & Internship notices into production safely."

    def add_arguments(self, parser):
        parser.add_argument(
            "--update",
            action="store_true",
            help="Update matching existing notices in place with exact DOCX content and resync registers.",
        )
        parser.add_argument(
            "--user-email",
            type=str,
            default="",
            help="Optional creator user email for Created By / audit records.",
        )
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Execute inside a rolled-back transaction without persisting database writes.",
        )

    def handle(self, *args, **options):
        actor = _resolve_actor(options.get("user_email"))
        update_existing = bool(options.get("update"))
        dry_run = bool(options.get("dry_run"))

        if options.get("user_email") and not actor:
            self.stdout.write(
                self.style.WARNING(
                    f"User '{options['user_email']}' not found; seeding with system/fallback actor."
                )
            )

        with transaction.atomic():
            summary = seed_official_notices(actor=actor, update_existing=update_existing)
            if dry_run:
                transaction.set_rollback(True)

        prefix = "[DRY-RUN] " if dry_run else ""
        self.stdout.write(
            self.style.SUCCESS(
                f"{prefix}Official notices seeded: "
                f"created={summary['created']}, updated={summary['updated']}, skipped={summary['skipped']}."
            )
        )
