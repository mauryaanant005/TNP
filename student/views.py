import json
import logging
from django.core.cache import cache
from base.error_utils import safe_error_payload
from rest_framework.views import APIView
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.response import Response
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from django.core.exceptions import ValidationError as DjangoValidationError
from base.permissions import ROLES, HasRole
from base.upload_validators import (
    MB,
    sanitize_upload_filename,
    validate_file_magic,
)
from django.http import Http404
from rest_framework.generics import RetrieveAPIView
from rest_framework.generics import ListAPIView
from django.shortcuts import get_object_or_404
from .models import (
    Student,
    Resume,
    StudentPlacementAppliedCompany,
    PlacementCompanyProgress,
    StudentOffer
)

logger = logging.getLogger(__name__)
from .serializers import (
    ResumeSerializer,
    SessionAttendanceSerializer,
    StudentSerializer,
    InternshipAcceptanceSerializer,
)

from program_coordinator_api.models import (
    AttendanceData,
)
from placements.services import (
    is_student_eligible as is_student_eligible_for_company,
    is_student_eligible_for_offer,
)
from placements.models import CompanyRegistration, JobOffer
from internship_api.models import InternshipAcceptance
from program_coordinator_api.models import TrainingPerformance, TrainingPerformanceCategory

class StudentTrainingPerformanceAPIView(APIView):
    permission_classes = [HasRole.of(*ROLES.STUDENT)]

    def get(self, request):
        cache_key = f"training_perf_{request.user.id}"
        cached_data = cache.get(cache_key)
        if cached_data:
            return Response(cached_data, status=status.HTTP_200_OK)

        try:
            # Get current logged-in student's UID
            student = get_object_or_404(Student, user=request.user)
            uid = student.uid

            # Fetch all TrainingPerformance records for this UID
            performances = TrainingPerformance.objects.filter(student=student).prefetch_related("categories")

            if not performances.exists():
                return Response(
                    {"message": "No training performance records found for this student."},
                    status=status.HTTP_200_OK
                )

            # Build clean minimal response
            data = {
                "uid": uid,
                "training_performance": [],
            }

            for perf in performances:
                # Get all category marks for this training type
                categories = perf.categories.all()
                category_data = [
                    {"category_name": c.category_name, "marks": c.marks}
                    for c in categories
                ]

                data["training_performance"].append({
                    "training_type": perf.training_type,
                    "categories": category_data,
                    "semester": perf.semester,
                    "date": perf.date,
                })

            cache.set(cache_key, data, 60)
            return Response(data, status=status.HTTP_200_OK)

        except Http404:
            return Response(
                {"error": "Student profile not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
        except Exception as e:
            logger.exception("StudentTrainingPerformanceAPIView error")
            return Response(
                safe_error_payload(e),
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )



class StudentDataView(APIView):
    permission_classes = [HasRole.of(*ROLES.STUDENT)]

    def get(self, request):
        try:
            student = Student.objects.get(user=request.user)
            response_serializer = StudentSerializer(student)
            student_data = response_serializer.data
            return Response({"student": student_data})
        except Student.DoesNotExist:
            return Response({'error': 'Student not found'}, status=status.HTTP_404_NOT_FOUND)
        except Exception as e:
            return Response(safe_error_payload(e), status=status.HTTP_400_BAD_REQUEST)


class SessionAttendanceAPIView(APIView):
    permission_classes = [HasRole.of(*ROLES.STUDENT)]

    def get(self, request):
        cache_key = f"session_attendance_{request.user.id}"
        cached_data = cache.get(cache_key)
        if cached_data:
            return Response(cached_data)

        try:
            student = Student.objects.get(user=request.user)
            attendance_data = AttendanceData.objects.filter(
                uid=student.uid
            )

            serializer = SessionAttendanceSerializer(
                attendance_data, many=True
            )  # Serialize data
            cache.set(cache_key, serializer.data, 60)
            return Response(serializer.data)  # Return JSON response
        except Student.DoesNotExist:
            return Response({"error": "Student not found"}, status=404)


class StudentProfileView(RetrieveAPIView):
    serializer_class = StudentSerializer

    permission_classes = [HasRole.of(*ROLES.STUDENT)]

    def get(self, request, *args, **kwargs):
        cache_key = f"student_profile_{request.user.id}"
        cached_data = cache.get(cache_key)
        if cached_data:
            return Response(cached_data)
        
        response = super().get(request, *args, **kwargs)
        cache.set(cache_key, response.data, 60)
        return response

    def get_object(self):
        user = self.request.user

        try:
            student_profile = Student.objects.select_related(
                'user'
            ).prefetch_related(
                'academic_performance',
                'academic_attendance',
            ).get(user=user) # The key filter: user=request.user

            return student_profile

        except Student.DoesNotExist:
            raise Http404("No Student profile found for this user.")


class StudentResumeUploadView(APIView):
    """Upload or remove a student's saved Personal Info resume (PDF/DOC/DOCX <= 10 MB)."""

    permission_classes = [HasRole.of(*ROLES.STUDENT)]
    parser_classes = [MultiPartParser, FormParser]
    ALLOWED_EXTENSIONS = {"pdf", "doc", "docx"}
    MAX_SIZE_BYTES = 10 * MB

    def post(self, request):
        student = Student.objects.filter(user=request.user).first()
        if not student:
            return Response(
                {"error": "Student profile not found for current user."},
                status=status.HTTP_404_NOT_FOUND,
            )

        uploaded = request.FILES.get("resume") or request.FILES.get("file")
        if not uploaded:
            return Response(
                {"error": "Please select a resume file to upload."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if uploaded.size > self.MAX_SIZE_BYTES:
            return Response(
                {"error": "Resume file must be 10 MB or smaller."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            validate_file_magic(uploaded, allowed_extensions=self.ALLOWED_EXTENSIONS)
        except DjangoValidationError as exc:
            return Response(
                {"error": exc.messages[0] if getattr(exc, "messages", None) else str(exc)},
                status=status.HTTP_400_BAD_REQUEST,
            )

        uploaded.name = sanitize_upload_filename(uploaded.name)
        if student.resume_file:
            student.resume_file.delete(save=False)
        student.resume_file = uploaded
        student.save(update_fields=["resume_file"])
        cache.delete(f"student_profile_{request.user.id}")

        return Response(
            {
                "message": "Resume uploaded successfully.",
                "resume_file": student.resume_file.url if student.resume_file else "",
            },
            status=status.HTTP_200_OK,
        )

    def delete(self, request):
        student = Student.objects.filter(user=request.user).first()
        if not student:
            return Response(
                {"error": "Student profile not found for current user."},
                status=status.HTTP_404_NOT_FOUND,
            )
        if student.resume_file:
            student.resume_file.delete(save=True)
        cache.delete(f"student_profile_{request.user.id}")
        return Response({"message": "Resume removed successfully."}, status=status.HTTP_200_OK)


class ResumeView(APIView):
    permission_classes = [HasRole.of(*ROLES.STUDENT)]

    def get(self, request):
        try:
            student = Student.objects.get(user=request.user)
            resume = Resume.objects.get(student=student)
            serializer = ResumeSerializer(resume)
            return Response(serializer.data)
        except Resume.DoesNotExist:
            return Response(
                {"message": "Resume not found"}, status=status.HTTP_404_NOT_FOUND
            )

    def post(self, request):
        try:
            student = Student.objects.get(user=request.user)
            data_str = request.data.get('data')
            if not data_str:
                return Response({'data': 'This field is required.'}, status=status.HTTP_400_BAD_REQUEST)
            try:
                data = json.loads(data_str)
            except json.JSONDecodeError:
                return Response({'data': 'Invalid JSON string.'}, status=status.HTTP_400_BAD_REQUEST)
            profile_image = request.data.get('profile_image')
            if profile_image:
                data['profile_image'] = profile_image
            serializer = ResumeSerializer(data=data, context={'request': request})
            if serializer.is_valid():
                serializer.save(student=student)
                return Response(serializer.data, status=status.HTTP_201_CREATED)
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        except Exception as e:
            return Response(
                safe_error_payload(e),
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )

    def put(self, request):
        try:
            data_str = request.data.get('data')
            if not data_str:
                return Response({'data': 'This field is required.'}, status=status.HTTP_400_BAD_REQUEST)
            try:
                data = json.loads(data_str)
            except json.JSONDecodeError:
                return Response({'data': 'Invalid JSON string.'}, status=status.HTTP_400_BAD_REQUEST)
            profile_image = request.data.get('profile_image')
            if profile_image:
                data['profile_image'] = profile_image
            student = Student.objects.get(user=request.user)
            resume = Resume.objects.get(student=student)
            serializer = ResumeSerializer(
            instance=resume,
            data=data,
            context={'request': request},
            partial=True
        )
            if serializer.is_valid():
                serializer.save()
                return Response(serializer.data)
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        except Resume.DoesNotExist:
            return Response(
                {"message": "Resume not found"}, status=status.HTTP_404_NOT_FOUND
            )

class PlacementCompanyAPIView(APIView):
    permission_classes = [HasRole.of(*ROLES.STUDENT)]

    def post(self, request):
        try:
            try:
                student = Student.objects.get(user=request.user)
            except Student.DoesNotExist:
                return Response(
                    {"message": "You can't fill this form"},
                    status=status.HTTP_404_NOT_FOUND
                )

            data = request.data
            interest = str(data.get("interest") or "").strip().lower()
            company_id = data.get("company_id")

            if not company_id:
                return Response(
                    {"message": "Company ID is required"},
                    status=status.HTTP_400_BAD_REQUEST
                )
            if interest not in ["yes", "no", "true", "false"]:
                return Response(
                    {"message": "Please select whether you are interested in applying."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            company = get_object_or_404(CompanyRegistration, id=company_id)
            if StudentPlacementAppliedCompany.objects.filter(student=student, company=company).exists():
                return Response(
                    {"message": "You have already responded for this company"},
                    status=status.HTTP_400_BAD_REQUEST
                )
            if interest in ["no", "false"]:
                reason = str(data.get("reason") or "").strip()
                if not reason:
                    return Response(
                        {"message": "Please provide a reason"},
                        status=status.HTTP_400_BAD_REQUEST
                    )

                StudentPlacementAppliedCompany.objects.create(
                    student=student,
                    company=company,
                    job_offer=None,
                    interested=False,
                    not_interested_reason=reason
                )
                cache.delete(f"placement_card_{request.user.id}")

                return Response(
                    {"message": "Response recorded"},
                    status=status.HTTP_201_CREATED
                )

            company_offers = JobOffer.objects.filter(form=company)
            offer = None
            if company_offers.exists():
                offer_id = data.get("offer_id")
                offer_role = str(data.get("offer_role") or "").strip()
                if offer_id:
                    offer = company_offers.filter(id=offer_id).first()
                if offer is None and offer_role:
                    offer = company_offers.filter(role__iexact=offer_role).first()
                if offer is None and not offer_role and company_offers.count() == 1:
                    offer = company_offers.first()
                if offer is None:
                    return Response(
                        {"message": "Please select a valid job offer role."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                is_eligible = is_student_eligible_for_offer(student, company, offer)
            else:
                is_eligible = is_student_eligible_for_company(student, company)

            if not is_eligible:
                return Response(
                    {"message": "You are not eligible for this company"},
                    status=status.HTTP_400_BAD_REQUEST
                )
            applied = StudentPlacementAppliedCompany.objects.create(
                student=student,
                company=company,
                job_offer=offer,
                interested=True,
                not_interested_reason=""
            )
            PlacementCompanyProgress.objects.get_or_create(
                application=applied
            )
            cache.delete(f"placement_card_{request.user.id}")
            return Response(
                {"message": "You are registered"},
                status=status.HTTP_201_CREATED
            )

        except Exception as e:
            return Response(
                safe_error_payload(e),
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )


class PlacementCard(APIView):
    permission_classes = [HasRole.of(*ROLES.STUDENT)]
    def get(self, request, *args, **kwargs):
        cache_key = f"placement_card_{request.user.id}"
        cached_data = cache.get(cache_key)
        if cached_data:
            return Response(cached_data)

        try:
            student = get_object_or_404(Student, user=request.user)
        except Student.DoesNotExist:
            return Response(
                {"error": "No student profile found for this user."},
                status=status.HTTP_404_NOT_FOUND
            )
        applications_qs = StudentPlacementAppliedCompany.objects.filter(
            student=student
        ).select_related(
            'company',
            'job_offer',
            'application'
        )

        applied_companies_data = []
        for app in applications_qs:

            job_offer_details = None
            if app.job_offer:
                job_offer_details = {
                    "id": app.job_offer.id,
                    "role": getattr(app.job_offer, 'role', str(app.job_offer.id))
                }

            progress_details = {}
            try:
                progress = app.application
                progress_details = {
                    "id": progress.id,
                    "registered": progress.registered,
                    "aptitude_test": progress.aptitude_test,
                    "coding_test": progress.coding_test,
                    "technical_interview": progress.technical_interview,
                    "hr_interview": progress.hr_interview,
                    "gd": progress.gd,
                    "final_result": progress.final_result,
                }
            except PlacementCompanyProgress.DoesNotExist:
                progress_details = {
                    "id": None,
                    "registered": False,
                    "aptitude_test": False,
                    "coding_test": False,
                    "technical_interview": False,
                    "hr_interview": False,
                    "gd": False,
                    "final_result": "Pending",
                }

            app_data = {
                "application_id": app.id,
                "company_id": app.company.id,
                "company_name": app.company.name,
                "job_offer": job_offer_details,
                "interested": app.interested,
                "not_interested_reason": app.not_interested_reason,
                "application_date": app.application_date.isoformat(),
                "progress": progress_details
            }
            applied_companies_data.append(app_data)
        offers_qs = StudentOffer.objects.filter(
            student=student
        ).select_related(
            'company',
            'job_offer'
        )
        offers_data = []
        for offer in offers_qs:
            job_offer_details = None
            if offer.job_offer:
                job_offer_details = {
                    "id": offer.job_offer.id,
                    "role": getattr(offer.job_offer, 'role', str(offer.job_offer.id))
                }
            offer_data = {
                "offer_id": offer.id,
                "company_id": offer.company.id,
                "company_name": offer.company.name,
                "job_offer": job_offer_details,
                "offer_type": offer.get_offer_type_display(),
                "status": offer.get_status_display(),
                "salary": offer.salary,
                "role": offer.role,
                "offer_date": offer.offer_date.isoformat(),
                "is_aedp_pli": offer.is_aedp_pli,
                "is_aedp_ojt": offer.is_aedp_ojt,
            }
            offers_data.append(offer_data)
        response_data = {
            "applications": applied_companies_data,
            "offers": offers_data,
            "academic_year": student.academic_year,
        }

        cache.set(cache_key, response_data, 60)
        return Response(response_data, status=status.HTTP_200_OK)


class StudentInternshipListView(ListAPIView):
    permission_classes = [HasRole.of(*ROLES.STUDENT)]
    serializer_class = InternshipAcceptanceSerializer

    def get(self, request, *args, **kwargs):
        page = request.query_params.get("page", 1)
        cache_key = f"student_internships_{request.user.id}_page_{page}"
        cached_data = cache.get(cache_key)
        if cached_data:
            return Response(cached_data)
        
        response = super().get(request, *args, **kwargs)
        cache.set(cache_key, response.data, 60)
        return response

    def get_queryset(self):
        try:
            student = Student.objects.get(user=self.request.user)
            return InternshipAcceptance.objects.filter(student=student)
        except Student.DoesNotExist:
            return InternshipAcceptance.objects.none()


class DeleteAccountView(APIView):
    permission_classes = [HasRole.of(*ROLES.STUDENT)]

    def delete(self, request, *args, **kwargs):
        user = request.user
        try:
            # User delete cascades to Student, Resume, Offers, etc.
            user.delete()
            return Response({"message": "Account successfully deleted"}, status=status.HTTP_200_OK)
        except Exception as e:
            return Response(safe_error_payload(e), status=status.HTTP_500_INTERNAL_SERVER_ERROR)