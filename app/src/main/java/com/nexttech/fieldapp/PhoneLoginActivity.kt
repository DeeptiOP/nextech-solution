package com.nexttech.fieldapp

import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import android.util.Log
import androidx.activity.ComponentActivity
import com.google.firebase.FirebaseException
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.PhoneAuthCredential
import com.google.firebase.auth.PhoneAuthOptions
import com.google.firebase.auth.PhoneAuthProvider
import java.util.concurrent.TimeUnit
import android.content.Intent
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.FirebaseFirestoreException

@Suppress("HardcodedText")
class PhoneLoginActivity : ComponentActivity() {

    private companion object {
        const val FIRESTORE_LOG_TAG = "EmployeeLoginFirestore"
    }

    private lateinit var auth: FirebaseAuth
    private lateinit var phoneInput: EditText
    private lateinit var otpInput: EditText
    private lateinit var statusText: TextView
    private lateinit var sendOtpButton: Button
    private lateinit var verifyOtpButton: Button
    private lateinit var retrySessionButton: Button

    private var verificationId: String? = null
    private var resendToken: PhoneAuthProvider.ForceResendingToken? = null
    private var checkingEmployee = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        auth = FirebaseAuth.getInstance()

        val scrollView = ScrollView(this).apply {
            isFillViewport = true
            isVerticalScrollBarEnabled = true
        }

        val layout = LinearLayout(this)
        layout.orientation = LinearLayout.VERTICAL
        layout.gravity = Gravity.CENTER
        layout.setPadding(40, 40, 40, 40)

        val title = TextView(this)
        title.text = "NEXT TECH SOLUTION"
        title.textSize = 24f
        title.gravity = Gravity.CENTER

        val subtitle = TextView(this)
        subtitle.text = "Employee Login"
        subtitle.textSize = 18f
        subtitle.gravity = Gravity.CENTER

        phoneInput = EditText(this)
        phoneInput.hint = "Enter mobile number (+91)"
        phoneInput.inputType = 3

        sendOtpButton = Button(this)
        sendOtpButton.text = "Send OTP"

        otpInput = EditText(this)
        otpInput.hint = "Enter OTP"
        otpInput.inputType = 2

        verifyOtpButton = Button(this)
        verifyOtpButton.text = "Verify OTP"

        statusText = TextView(this)
        statusText.gravity = Gravity.CENTER

        retrySessionButton = Button(this)
        retrySessionButton.text = "Retry account check"
        retrySessionButton.visibility = View.GONE

        layout.addView(title)
        layout.addView(subtitle)
        layout.addView(phoneInput)
        layout.addView(sendOtpButton)
        layout.addView(otpInput)
        layout.addView(verifyOtpButton)
        layout.addView(statusText)
        layout.addView(retrySessionButton)

        scrollView.addView(
            layout,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT
            )
        )
        setContentView(scrollView)

        sendOtpButton.setOnClickListener {
            sendOtp()
        }

        verifyOtpButton.setOnClickListener {
            verifyOtp()
        }

        retrySessionButton.setOnClickListener {
            auth.currentUser?.phoneNumber?.let { phone ->
                checkEmployeeProfile(phone)
            }
        }

        updateAuthenticationControls()
        restoreSessionIfAvailable()
    }

    private fun restoreSessionIfAvailable() {
        auth.currentUser?.phoneNumber?.let { phone ->
            checkEmployeeProfile(phone)
        }
    }

    private fun sendOtp() {

        val phone = phoneInput.text.toString().trim()

        if (phone.isEmpty()) {
            Toast.makeText(this, "Enter mobile number", Toast.LENGTH_SHORT).show()
            return
        }

        if (!phone.startsWith("+")) {
            Toast.makeText(
                this,
                "Enter number with country code, e.g. +91",
                Toast.LENGTH_LONG
            ).show()
            return
        }

        statusText.text = "Sending OTP..."

        val options = PhoneAuthOptions.newBuilder(auth)
            .setPhoneNumber(phone)
            .setTimeout(60L, TimeUnit.SECONDS)
            .setActivity(this)
            .setCallbacks(object :
                PhoneAuthProvider.OnVerificationStateChangedCallbacks() {

                override fun onVerificationCompleted(
                    credential: PhoneAuthCredential
                ) {
                    signInWithCredential(credential)
                }

                override fun onVerificationFailed(
                    e: FirebaseException
                ) {
                    statusText.text = "OTP failed"

                    Toast.makeText(
                        this@PhoneLoginActivity,
                        e.message ?: "Verification failed",
                        Toast.LENGTH_LONG
                    ).show()
                }

                override fun onCodeSent(
                    id: String,
                    token: PhoneAuthProvider.ForceResendingToken
                ) {
                    verificationId = id
                    resendToken = token

                    statusText.text = "OTP sent successfully"

                    Toast.makeText(
                        this@PhoneLoginActivity,
                        "OTP sent",
                        Toast.LENGTH_SHORT
                    ).show()
                }
            })
            .build()

        PhoneAuthProvider.verifyPhoneNumber(options)
    }

    private fun verifyOtp() {

        val code = otpInput.text.toString().trim()
        val id = verificationId

        if (id == null) {
            Toast.makeText(
                this,
                "Please send OTP first",
                Toast.LENGTH_SHORT
            ).show()
            return
        }

        if (code.length != 6) {
            Toast.makeText(
                this,
                "Enter valid 6-digit OTP",
                Toast.LENGTH_SHORT
            ).show()
            return
        }

        val credential = PhoneAuthProvider.getCredential(id, code)

        signInWithCredential(credential)
    }

    private fun signInWithCredential(credential: PhoneAuthCredential) {

        auth.signInWithCredential(credential)
            .addOnCompleteListener(this) { task ->

                if (task.isSuccessful) {

                    val phone = auth.currentUser?.phoneNumber

                    if (phone == null) {
                        auth.signOut()
                        updateAuthenticationControls()
                        Toast.makeText(
                            this,
                            "Phone number not found",
                            Toast.LENGTH_LONG
                        ).show()
                        return@addOnCompleteListener
                    }

                    checkEmployeeProfile(phone, showWelcome = true)

                } else {
                    updateAuthenticationControls()

                    Toast.makeText(
                        this,
                        task.exception?.message ?: "Invalid OTP",
                        Toast.LENGTH_LONG
                    ).show()
                }
            }
    }

    private fun checkEmployeeProfile(phone: String, showWelcome: Boolean = false) {
        if (checkingEmployee) return

        checkingEmployee = true
        statusText.text = "Checking employee details..."
        updateAuthenticationControls()

        FirebaseFirestore.getInstance()
            .collection("users")
            .document(phone)
            .get()
            .addOnSuccessListener { document ->
                checkingEmployee = false

                if (auth.currentUser?.phoneNumber != phone) {
                    Log.e(
                        FIRESTORE_LOG_TAG,
                        "event=profile_lookup_identity_mismatch operation=GET_DOCUMENT"
                    )
                    updateAuthenticationControls()
                    statusText.text = "Login session changed. Please sign in again."
                    return@addOnSuccessListener
                }

                val active = document.get("active") == true
                Log.i(
                    FIRESTORE_LOG_TAG,
                    "event=profile_lookup_complete operation=GET_DOCUMENT " +
                        "profileExists=${document.exists()} activeIsBooleanTrue=$active"
                )

                when {
                    !document.exists() -> {
                        auth.signOut()
                        updateAuthenticationControls()
                        statusText.text = "Employee not registered."
                        Toast.makeText(
                            this,
                            "Employee not registered",
                            Toast.LENGTH_LONG
                        ).show()
                    }

                    !active -> {
                        auth.signOut()
                        updateAuthenticationControls()
                        statusText.text = "Your account is inactive."
                        Toast.makeText(
                            this,
                            "Your account is inactive",
                            Toast.LENGTH_LONG
                        ).show()
                    }

                    else -> {
                        val employeeName = document.getString("name") ?: "Employee"
                        val employeeRole = document.getString("role") ?: "technician"
                        if (showWelcome) {
                            Toast.makeText(
                                this,
                                "Welcome $employeeName",
                                Toast.LENGTH_LONG
                            ).show()
                        }

                        val intent = Intent(this, MainActivity::class.java).apply {
                            putExtra("EMPLOYEE_ROLE", employeeRole)
                            putExtra("EMPLOYEE_NAME", employeeName)
                            putExtra("EMPLOYEE_PHONE", phone)
                        }
                        startActivity(intent)
                        finish()
                    }
                }
            }
            .addOnFailureListener { exception ->
                checkingEmployee = false
                logProfileLookupFailure(exception)
                updateAuthenticationControls()
                statusText.text =
                    "Could not verify your account. Check your connection and retry."
                Toast.makeText(
                    this,
                    "Account verification failed.",
                    Toast.LENGTH_LONG
                ).show()
            }
    }

    private fun logProfileLookupFailure(exception: Exception) {
        val code = (exception as? FirebaseFirestoreException)?.code?.name
            ?: exception.javaClass.simpleName
        Log.e(
            FIRESTORE_LOG_TAG,
            "event=firestore_read_failed operation=GET_DOCUMENT collection=users code=$code"
        )
    }

    private fun updateAuthenticationControls() {
        val hasAuthenticatedUser = auth.currentUser != null
        sendOtpButton.isEnabled = !checkingEmployee && !hasAuthenticatedUser
        verifyOtpButton.isEnabled = !checkingEmployee && !hasAuthenticatedUser
        retrySessionButton.isEnabled = !checkingEmployee && hasAuthenticatedUser
        retrySessionButton.visibility =
            if (hasAuthenticatedUser) View.VISIBLE else View.GONE
    }
}